import type { UtilityType } from "@/generated/prisma/client";
import { getTenantUtilityArrears } from "@/lib/actions/tenant-rent";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { dueTicks, joinUnits } from "@/lib/combined-rent";
import { startingChoice } from "@/lib/rent-bill-ready";
import { isPaymentMonth } from "@/lib/payment-month";
import { prisma } from "@/lib/prisma";
import { addMonthsToMonthStr, multiMonthBalances } from "@/lib/rent-balances";
import { sortByUnitLabel } from "@/lib/unit-label-key";

export type CombinedDueLine = {
  leaseId: string; unitLabel: string; month: string; remainingCents: number;
  // Set for a utility bill; a rent line has none of these.
  billId?: string; type?: UtilityType; meterName?: string | null;
  // Starts ticked: it is on this month's bill.
  ticked?: boolean;
};

// Unpaid rent and utility bills of every active unit that this lease's tenant holds in the same
// market: rent up to this month (or the later month picked on the rent page), bills up to this month.
export async function getCombinedRentDue(leaseId: string, requestedMonth?: string) {
  const lease = await prisma.tenantLease.findUnique({
    where: { id: leaseId },
    select: { tenantId: true, tenant: { select: { name: true } }, unit: { select: { unitType: { select: { propertyId: true } } } } },
  });
  if (!lease) return null;
  const { propertyId } = lease.unit.unitType;
  const leases = await prisma.tenantLease.findMany({
    where: { tenantId: lease.tenantId, status: "ACTIVE", unit: { unitType: { propertyId, property: { deletedAt: null } } } },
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
  const shops = sortByUnitLabel(leases, (item) => item.unit.label);
  const utilities = await Promise.all(shops.map((shop) => getTenantUtilityArrears(shop.id, true)));
  const lines = shops.flatMap((shop, index): CombinedDueLine[] => [
      ...multiMonthBalances(shop, current)
        .filter(({ month }) => month <= through)
        .map(({ month, remainingCents }) => ({ leaseId: shop.id, unitLabel: shop.unit.label, month, remainingCents })),
      ...utilities[index].map((bill) => ({
        leaseId: shop.id, unitLabel: shop.unit.label, month: bill.month, billId: bill.id, type: bill.type,
        meterName: bill.meterName, remainingCents: Math.round(bill.remaining * 100),
      })),
    ]).sort((a, b) => a.month.localeCompare(b.month));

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
    tenantName: lease.tenant.name,
    propertyId,
    propertyName: shops[0].unit.unitType.property.name,
    units: joinUnits(shops.map((shop) => shop.unit.label)),
    leaseIds,
    lines: lines.map((line, index) => ({ ...line, ticked: ticks[index] })),
  };
}
