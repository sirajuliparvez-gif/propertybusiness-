"use server";

import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { isDeepStrictEqual } from "node:util";
import { requireCurrentUser } from "@/lib/auth/session";
import { dhakaISO, dhakaTodayISO } from "@/lib/dhaka-time";
import { isPaymentMonth } from "@/lib/payment-month";
import { prisma } from "@/lib/prisma";
import { rentBillPrintRows, type RentBillPrintRowKey } from "@/lib/rent-bill-print";
import { formatRentBillNumber, legacyRentBillNumber } from "@/lib/rent-bill-number";
import { readBillChoice } from "@/lib/rent-bill-ready";
import { getTenantProfile } from "@/lib/tenants-data";

export async function confirmRentBillPrint(
  tenantLeaseId: string,
  month: string,
  previousRevision: number,
  selected: RentBillPrintRowKey[],
  preview: string,
  arrearsIds: string[] = [],
) {
  await requireCurrentUser();
  if (!await recordBillPrint(tenantLeaseId, month, previousRevision, selected, preview, arrearsIds)) return false;
  const locale = await getLocale();
  revalidatePath(`/${locale}/rent`);
  revalidatePath(`/${locale}/rent/${tenantLeaseId}/invoice`);
  return true;
}

// Records that a bill was printed, if what was printed is still what the bill comes to.
async function recordBillPrint(
  tenantLeaseId: string,
  month: string,
  previousRevision: number,
  selected: RentBillPrintRowKey[],
  preview: string,
  arrearsIds: string[],
) {
  if (typeof tenantLeaseId !== "string" || !Array.isArray(selected) || typeof preview !== "string") return false;
  if (!isPaymentMonth(month) || month > dhakaTodayISO().slice(0, 7) ||
      !Number.isSafeInteger(previousRevision) || previousRevision < 0) return false;
  const tenant = await getTenantProfile(tenantLeaseId);
  if (!tenant || tenant.leaseStatus !== "ACTIVE") return false;
  if (!Array.isArray(arrearsIds) || arrearsIds.some((id) => typeof id !== "string")) return false;
  const rows = rentBillPrintRows(tenant, month, arrearsIds).filter(({ key }) => selected.includes(key));
  const revision = previousRevision + 1;
  try {
    const previewRows: unknown = JSON.parse(preview);
    if (!rows.length || !isDeepStrictEqual(rows, previewRows)) return false;
    await prisma.$transaction(async (tx) => {
      const latest = await tx.rentBillPrint.findFirst({
        where: { tenantLeaseId, month }, orderBy: { revision: "desc" },
      });
      if (latest?.revision === revision && isDeepStrictEqual(latest.rows, previewRows)) return;
      if ((latest?.revision ?? 0) !== previousRevision) throw new Error("Print revision changed");
      await tx.rentBillPrint.create({ data: { tenantLeaseId, month, revision, rows } });
    }, { isolationLevel: "Serializable" });
  } catch {
    return false;
  }
  return true;
}

// The print-all page: records every bill that was printed. Returns the shop and month
// ("leaseId|month") of every bill that changed in the meantime and so was not recorded.
export async function confirmRentBillPrints(bills: {
  leaseId: string; month: string; revision: number; keys: RentBillPrintRowKey[]; preview: string; arrearsIds: string[];
}[]) {
  await requireCurrentUser();
  if (!Array.isArray(bills) || !bills.length || bills.length > 500) return null;
  const failed: string[] = [];
  for (const bill of bills) {
    const saved = await recordBillPrint(bill?.leaseId, bill?.month, bill?.revision, bill?.keys, bill?.preview, bill?.arrearsIds).catch(() => false);
    if (!saved) failed.push(`${bill?.leaseId}|${bill?.month}`);
  }
  const locale = await getLocale();
  revalidatePath(`/${locale}/rent`, "layout");
  return { failed };
}

export async function reserveRentBillNumber(tenantLeaseId: string, month: string) {
  await requireCurrentUser();
  return assignBillNumber(tenantLeaseId, month);
}

// The print-all page: a number for every shop and month that has none yet, in the order the bills
// print. Keyed "leaseId|month".
export async function reserveRentBillNumbers(bills: { leaseId: string; month: string }[]) {
  await requireCurrentUser();
  if (!Array.isArray(bills) || bills.length > 500 || bills.some((bill) => typeof bill?.leaseId !== "string" || typeof bill?.month !== "string")) return null;
  const numbers: Record<string, string> = {};
  for (const { leaseId, month } of bills) {
    const key = `${leaseId}|${month}`;
    if (numbers[key]) continue;
    const number = await assignBillNumber(leaseId, month);
    if (!number) return null;
    numbers[key] = number;
  }
  return numbers;
}

async function assignBillNumber(tenantLeaseId: string, month: string) {
  if (!isPaymentMonth(month) || month !== month.trim() || month > dhakaTodayISO().slice(0, 7)) return null;

  return prisma.$transaction(async (tx) => {
    const lease = await tx.tenantLease.findUnique({
      where: { id: tenantLeaseId },
      select: { status: true, startDate: true, unit: { select: { unitType: { select: { propertyId: true } } } } },
    });
    if (!lease) return null;
    const propertyId = lease.unit.unitType.propertyId;
    // All number assignments in this market share this lock. Read committed
    // lets a waiting transaction see the assignment made by the previous one.
    const [market] = await tx.$queryRaw<{ billMarketCode: number }[]>`
      SELECT "billMarketCode" FROM "Property" WHERE id = ${propertyId} AND "deletedAt" IS NULL FOR UPDATE
    `;
    if (!market) return null;
    const billKey = { tenantLeaseId, month };
    const assigned = await tx.rentBillNumber.findUnique({
      where: { tenantLeaseId_month: billKey },
      select: { serial: true, property: { select: { billMarketCode: true } } },
    });
    if (assigned) return formatRentBillNumber(assigned.property.billMarketCode, month, assigned.serial);

    const oldPrint = await tx.rentBillPrint.findFirst({ where: billKey, select: { revision: true } });
    if (oldPrint) return legacyRentBillNumber(tenantLeaseId, month);
    if (lease.status !== "ACTIVE" || month < dhakaISO(lease.startDate).slice(0, 7)) return null;

    const counter = await tx.rentBillCounter.upsert({
      where: { propertyId_month: { propertyId, month } },
      create: { propertyId, month, serial: 1 },
      update: { serial: { increment: 1 } },
      select: { serial: true },
    });
    await tx.rentBillNumber.create({ data: { ...billKey, propertyId, serial: counter.serial } });
    return formatRentBillNumber(market.billMarketCode, month, counter.serial);
  }, { isolationLevel: "ReadCommitted" });
}

// Saves bills as prepared, to be printed later by whoever does the printing. Several units that
// share one bill are saved together, all or none.
export async function saveRentBillReady(month: string, bills: { leaseId: string; selected: string[]; arrearsIds: string[] }[]) {
  const user = await requireCurrentUser();
  if (!isPaymentMonth(month) || month > dhakaTodayISO().slice(0, 7) ||
      !Array.isArray(bills) || !bills.length || bills.length > 50) return false;
  const rows = bills.flatMap((bill) => {
    const choice = typeof bill?.leaseId === "string" ? readBillChoice(bill.selected, bill.arrearsIds) : null;
    return choice ? [{ tenantLeaseId: bill.leaseId, ...choice }] : [];
  });
  if (rows.length !== bills.length) return false;
  const ids = [...new Set(rows.map((row) => row.tenantLeaseId))];
  if (ids.length !== rows.length || await prisma.tenantLease.count({ where: { id: { in: ids }, status: "ACTIVE" } }) !== ids.length) return false;
  const preparedAt = new Date();
  await prisma.$transaction(rows.map(({ tenantLeaseId, selected, arrearsIds }) => {
    const data = { selected, arrearsIds, preparedByName: user.name, preparedAt };
    return prisma.rentBillReady.upsert({
      where: { tenantLeaseId_month: { tenantLeaseId, month } },
      create: { tenantLeaseId, month, ...data },
      update: data,
    });
  }));
  const locale = await getLocale();
  revalidatePath(`/${locale}/rent`);
  for (const id of ids) revalidatePath(`/${locale}/rent/${id}/invoice`);
  return true;
}
