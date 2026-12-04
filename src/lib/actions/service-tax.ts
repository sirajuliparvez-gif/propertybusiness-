"use server";

import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import { requireCurrentUser } from "@/lib/auth/session";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { isPaymentMonth } from "@/lib/payment-month";
import { prisma } from "@/lib/prisma";
import { parseServiceTaxRate, serviceTaxAmount, serviceTaxData, type ServiceTaxRate } from "@/lib/service-tax";
import { getServiceTaxUnits, type ServiceTaxUnit } from "@/lib/service-tax-data";

export type ServiceTaxResult = { ok: true } | { ok: false; error: "invalid" | "paid" };

const validIds = (leaseIds: string[]) =>
  Array.isArray(leaseIds) && leaseIds.length > 0 && leaseIds.length <= 50 && leaseIds.every((id) => typeof id === "string" && id);

async function writeTaxBill(unit: ServiceTaxUnit, month: string, rate: ServiceTaxRate) {
  const lease = await prisma.tenantLease.findUnique({
    where: { id: unit.leaseId }, select: { unitId: true, unit: { select: { unitType: { select: { propertyId: true } } } } },
  });
  if (!lease) return;
  const amount = serviceTaxAmount(unit.rent, rate);
  await prisma.$transaction(async (tx) => {
    // One charge bill per unit and month, even when two people save at once.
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

// Charges (or stops charging, with a null rate) the service charge on these units from this month
// on. A flat amount is charged to each unit.
export async function setServiceTax(leaseIds: string[], month: string, input: { kind: string; value: string } | null): Promise<ServiceTaxResult> {
  const user = await requireCurrentUser();
  const rate = input == null ? null : parseServiceTaxRate(input.kind, input.value);
  if (!validIds(leaseIds) || !isPaymentMonth(month) || month > dhakaTodayISO().slice(0, 7) ||
      (input != null && rate == null)) return { ok: false, error: "invalid" };
  const units = await getServiceTaxUnits(leaseIds, month);
  if (!units.length) return { ok: false, error: "invalid" };
  // Money already taken against a charge bill is never rewritten.
  if (units.some((unit) => unit.paid)) return { ok: false, error: "paid" };

  if (rate == null) {
    await prisma.$transaction([
      prisma.utilityBill.deleteMany({ where: { tenantLeaseId: { in: leaseIds }, type: "SERVICE_TAX", month, paidAmount: 0 } }),
      prisma.tenantLease.updateMany({ where: { id: { in: leaseIds } }, data: serviceTaxData(null) }),
    ]);
  } else {
    await prisma.tenantLease.updateMany({ where: { id: { in: leaseIds } }, data: serviceTaxData(rate) });
    for (const unit of units) await writeTaxBill(unit, month, rate);
  }
  await recordAudit(user, {
    action: rate == null ? "serviceTax.remove" : "serviceTax.set",
    entity: "TenantLease",
    entityId: units[0].leaseId,
    summary: `Service charge ${month}: ${rate == null ? "removed" : rate.kind === "flat" ? `৳${rate.value} flat` : `${rate.value}%`} (${units.map((unit) => unit.unit).join(", ")})`,
    details: { month, rate, before: units.map(({ leaseId, rate: old, amount }) => ({ leaseId, rate: old, amount })) },
  });
  await refresh();
  return { ok: true };
}

// A tenant charged before is charged again this month, at the remembered rate, without being asked.
export async function applyRememberedServiceTax(leaseIds: string[], month: string) {
  await requireCurrentUser();
  if (!validIds(leaseIds) || month !== dhakaTodayISO().slice(0, 7)) return false;
  const due = (await getServiceTaxUnits(leaseIds, month)).filter((unit) => unit.rate != null && unit.amount == null);
  for (const unit of due) await writeTaxBill(unit, month, unit.rate!);
  if (due.length) await refresh();
  return due.length > 0;
}
