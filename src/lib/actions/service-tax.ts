"use server";

import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import { requireCurrentUser } from "@/lib/auth/session";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { isPaymentMonth } from "@/lib/payment-month";
import { prisma } from "@/lib/prisma";
import { parseTaxPercent, serviceTaxAmount } from "@/lib/service-tax";
import { getServiceTaxUnits, type ServiceTaxUnit } from "@/lib/service-tax-data";

export type ServiceTaxResult = { ok: true } | { ok: false; error: "invalid" | "paid" };

const validIds = (leaseIds: string[]) =>
  Array.isArray(leaseIds) && leaseIds.length > 0 && leaseIds.length <= 50 && leaseIds.every((id) => typeof id === "string" && id);

async function writeTaxBill(unit: ServiceTaxUnit, month: string, percent: number) {
  const lease = await prisma.tenantLease.findUnique({
    where: { id: unit.leaseId }, select: { unitId: true, unit: { select: { unitType: { select: { propertyId: true } } } } },
  });
  if (!lease) return;
  const amount = serviceTaxAmount(unit.rent, percent);
  await prisma.$transaction(async (tx) => {
    // One tax bill per unit and month, even when two people save at once.
    const existing = await tx.utilityBill.findFirst({ where: { tenantLeaseId: unit.leaseId, type: "SERVICE_TAX", month } });
    if (existing) {
      if (Number(existing.paidAmount) === 0) await tx.utilityBill.update({ where: { id: existing.id }, data: { amount } });
    } else if (amount > 0) {
      await tx.utilityBill.create({ data: {
        propertyId: lease.unit.unitType.propertyId, unitId: lease.unitId, tenantLeaseId: unit.leaseId,
        type: "SERVICE_TAX", month, dueDate: new Date(unit.dueDate), amount, paidByCompany: false,
      } });
    }
  }, { isolationLevel: "Serializable" });
}

async function refresh() {
  const locale = await getLocale();
  for (const path of ["/rent", "/utility-bills", "/dashboard"]) revalidatePath(`/${locale}${path}`);
}

// Charges (or stops charging, with a null rate) service tax on these units from this month on.
export async function setServiceTax(leaseIds: string[], month: string, percentInput: string | null): Promise<ServiceTaxResult> {
  const user = await requireCurrentUser();
  const percent = percentInput == null ? null : parseTaxPercent(percentInput);
  if (!validIds(leaseIds) || !isPaymentMonth(month) || month > dhakaTodayISO().slice(0, 7) ||
      (percentInput != null && percent == null)) return { ok: false, error: "invalid" };
  const units = await getServiceTaxUnits(leaseIds, month);
  if (!units.length) return { ok: false, error: "invalid" };
  // Money already taken against a tax bill is never rewritten.
  if (units.some((unit) => unit.paid)) return { ok: false, error: "paid" };

  if (percent == null) {
    await prisma.$transaction([
      prisma.utilityBill.deleteMany({ where: { tenantLeaseId: { in: leaseIds }, type: "SERVICE_TAX", month, paidAmount: 0 } }),
      prisma.tenantLease.updateMany({ where: { id: { in: leaseIds } }, data: { serviceTaxPercent: null } }),
    ]);
  } else {
    await prisma.tenantLease.updateMany({ where: { id: { in: leaseIds } }, data: { serviceTaxPercent: percent } });
    for (const unit of units) await writeTaxBill(unit, month, percent);
  }
  await recordAudit(user, {
    action: percent == null ? "serviceTax.remove" : "serviceTax.set",
    entity: "TenantLease",
    entityId: units[0].leaseId,
    summary: `Service tax ${month}: ${percent == null ? "removed" : `${percent}%`} (${units.map((unit) => unit.unit).join(", ")})`,
    details: { month, percent, before: units.map(({ leaseId, percent: old, amount }) => ({ leaseId, percent: old, amount })) },
  });
  await refresh();
  return { ok: true };
}

// A tenant charged before is charged again this month, at the remembered rate, without being asked.
export async function applyRememberedServiceTax(leaseIds: string[], month: string) {
  await requireCurrentUser();
  if (!validIds(leaseIds) || month !== dhakaTodayISO().slice(0, 7)) return false;
  const due = (await getServiceTaxUnits(leaseIds, month)).filter((unit) => unit.percent != null && unit.amount == null);
  for (const unit of due) await writeTaxBill(unit, month, unit.percent!);
  if (due.length) await refresh();
  return due.length > 0;
}
