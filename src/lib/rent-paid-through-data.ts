import { dhakaISO, dhakaMonthKey, dhakaNow } from "@/lib/dhaka-time";
import { prisma } from "@/lib/prisma";
import { addMonthsToMonthStr, multiMonthBalances } from "@/lib/rent-balances";
import { rentPaidThrough, type RentTaken } from "@/lib/rent-paid-through";
import { getRentReceipts } from "@/lib/rent-cash-data";
import { tenantUtilityArrearsWhere } from "@/lib/tenant-utility-arrears";

// For each lease, the month up to which everything is paid (see rentPaidThrough).
// Leases that have not paid even their first month are left out.
export async function getRentPaidThrough(leaseIds: string[]): Promise<Record<string, string>> {
  const ids = [...new Set(leaseIds)];
  if (!ids.length) return {};
  const currentMonth = dhakaMonthKey(dhakaNow());
  const leases = await prisma.tenantLease.findMany({
    where: { id: { in: ids }, status: "ACTIVE" },
    select: {
      id: true,
      unitId: true,
      startDate: true,
      endDate: true,
      movedOutAt: true,
      status: true,
      monthlyRentAmount: true,
      serviceChargeType: true,
      serviceChargeValue: true,
      rentRates: true,
      rentPayments: { select: { month: true, dueAmount: true, paidAmount: true } },
    },
  });
  if (!leases.length) return {};
  // The tenant's unpaid bills up to this month, picked exactly as the money form picks them,
  // including the shop's bills that were never tied to a tenant.
  const bills = await prisma.utilityBill.findMany({
    where: { OR: leases.map((lease) => tenantUtilityArrearsWhere(lease, addMonthsToMonthStr(currentMonth, 1))) },
    select: { unitId: true, tenantLeaseId: true, month: true, amount: true, paidAmount: true },
  });
  const result: Record<string, string> = {};
  for (const lease of leases) {
    const billMonths = bills
      .filter((bill) => bill.unitId === lease.unitId && (bill.tenantLeaseId ?? lease.id) === lease.id)
      .filter((bill) => bill.amount.minus(bill.paidAmount).greaterThan(0))
      .map((bill) => bill.month);
    const paidThrough = rentPaidThrough({
      owedMonths: multiMonthBalances(lease, currentMonth).map((balance) => balance.month),
      billMonths,
      startMonth: dhakaISO(lease.startDate).slice(0, 7),
    });
    if (paidThrough) result[lease.id] = paidThrough;
  }
  return result;
}

// Rent that came in this month, by lease, for the "already took rent this month" question.
// Only the leases asked for; each list holds every month's rent that arrived (see earlierRentTaken).
export async function getRentTakenThisMonth(leaseIds: string[]): Promise<Record<string, RentTaken[]>> {
  const ids = [...new Set(leaseIds)];
  if (!ids.length) return {};
  const receipts = await getRentReceipts(dhakaMonthKey(dhakaNow()), ids);
  const result: Record<string, RentTaken[]> = {};
  for (const { leaseId, forMonth, amount, paidOn } of receipts) {
    (result[leaseId] ??= []).push({ forMonth, amount, paidOn });
  }
  return result;
}
