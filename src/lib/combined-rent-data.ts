import type { UtilityType } from "@/generated/prisma/client";
import { getTenantUtilityArrears } from "@/lib/actions/tenant-rent";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { dueTicks, joinUnits } from "@/lib/combined-rent";
import { startingChoice } from "@/lib/rent-bill-ready";
import { isPaymentMonth } from "@/lib/payment-month";
import { prisma } from "@/lib/prisma";
import { addMonthsToMonthStr, collectableBalances } from "@/lib/rent-balances";
import { sortByUnitLabel } from "@/lib/unit-label-key";

export type CombinedDueLine = {
  leaseId: string; unitLabel: string; month: string; remainingCents: number;
  // Set for a utility bill; a rent line has none of these.
  billId?: string; type?: UtilityType; meterName?: string | null;
  // It is on this month's bill.
  ticked?: boolean;
  // Left behind on a shop this tenant has given up.
  leftShop?: boolean;
};

// Unpaid rent and utility bills of every unit this lease's tenant holds, or has left owing money, in
// the same market: rent up to this month (or the later month picked on the rent page), bills up to
// this month. `advance` is the rent of the months after that, for taking money ahead of time.
export async function getCombinedRentDue(leaseId: string, requestedMonth?: string) {
  const lease = await prisma.tenantLease.findUnique({
    where: { id: leaseId },
    select: { tenantId: true, tenant: { select: { name: true } }, unit: { select: { unitType: { select: { propertyId: true } } } } },
  });
  if (!lease) return null;
  const { propertyId } = lease.unit.unitType;
  const leases = await prisma.tenantLease.findMany({
    where: { tenantId: lease.tenantId, unit: { unitType: { propertyId, property: { deletedAt: null } } } },
    include: {
      rentRates: true,
      rentPayments: { select: { id: true, month: true, dueAmount: true, paidAmount: true } },
      unit: { select: { label: true, unitType: { select: { property: { select: { name: true } } } } } },
    },
  });
  if (!leases.length) return null;
  const current = dhakaTodayISO().slice(0, 7);
  const latest = addMonthsToMonthStr(current, 36);
  const through = requestedMonth && isPaymentMonth(requestedMonth) && requestedMonth > current && requestedMonth <= latest
    ? requestedMonth : current;
  const withDues = await Promise.all(sortByUnitLabel(leases, (item) => item.unit.label).map(async (shop) => ({
    shop, balances: collectableBalances(shop, current), bills: await getTenantUtilityArrears(shop.id, true),
  })));
  // Someone who left a shop and came back has two leases on it, and a bill with no tenant on it can
  // fit both. It is owed once, on the lease they hold now.
  const billOwner = new Map<string, string>();
  for (const { shop, bills } of [...withDues].sort((a, b) => Number(b.shop.status === "ACTIVE") - Number(a.shop.status === "ACTIVE"))) {
    for (const bill of bills) if (!billOwner.has(bill.id)) billOwner.set(bill.id, shop.id);
  }
  for (const due of withDues) due.bills = due.bills.filter((bill) => billOwner.get(bill.id) === due.shop.id);
  // A shop the tenant has left counts only while something is still owed on it.
  const open = withDues.filter(({ shop, balances, bills }) =>
    shop.status === "ACTIVE" || shop.id === leaseId || balances.length > 0 || bills.length > 0);
  const shops = open.map(({ shop }) => shop);
  const rentLines = open.flatMap(({ shop, balances }) => balances.map(({ month, remainingCents }): CombinedDueLine => ({
    leaseId: shop.id, unitLabel: shop.unit.label, month, remainingCents, leftShop: shop.status !== "ACTIVE" || undefined,
  })));
  const byMonth = (a: CombinedDueLine, b: CombinedDueLine) => a.month.localeCompare(b.month);
  const lines = [
    ...rentLines.filter(({ month }) => month <= through),
    ...open.flatMap(({ shop, bills }) => bills.map((bill): CombinedDueLine => ({
      leaseId: shop.id, unitLabel: shop.unit.label, month: bill.month, billId: bill.id, type: bill.type,
      meterName: bill.meterName, remainingCents: Math.round(bill.remaining * 100), leftShop: shop.status !== "ACTIVE" || undefined,
    }))),
  ].sort(byMonth);
  const advance = rentLines.filter(({ month, leftShop }) => month > through && !leftShop).sort(byMonth);

  // Older dues that the prepared or printed bill of that month carries.
  const billMonth = requestedMonth && isPaymentMonth(requestedMonth) && requestedMonth <= latest ? requestedMonth : current;
  const leaseIds = shops.map((shop) => shop.id);
  const [readied, printed] = await Promise.all([
    prisma.rentBillReady.findMany({ where: { tenantLeaseId: { in: leaseIds }, month: billMonth } }),
    prisma.rentBillPrint.findMany({ where: { tenantLeaseId: { in: leaseIds }, month: billMonth }, orderBy: { revision: "desc" } }),
  ]);
  const onBill = new Map(leaseIds.map((id) => [id, new Set(startingChoice(
    readied.find((item) => item.tenantLeaseId === id) ?? null,
    printed.find((item) => item.tenantLeaseId === id) ?? null,
  )?.arrearsIds ?? [])] as const));
  const ticks = dueTicks(lines, billMonth, current, onBill);

  return {
    tenantId: lease.tenantId,
    tenantName: lease.tenant.name,
    propertyId,
    propertyName: shops[0].unit.unitType.property.name,
    units: joinUnits(shops.map((shop) => shop.unit.label)),
    leaseIds,
    advance,
    lines: lines.map((line, index) => ({ ...line, ticked: ticks[index] })),
  };
}
