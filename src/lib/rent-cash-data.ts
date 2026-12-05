import { resolveListMonth } from "@/lib/list-month";
import { prisma } from "@/lib/prisma";

// Every rent payment that arrived in `month`, tenants who have since left included.
export async function getRentReceipts(month: string, tenantLeaseId?: string) {
  const { start, end } = resolveListMonth(month);
  const rows = await prisma.transaction.findMany({
    where: {
      type: { in: ["RENT_RECEIVED_FROM_TENANT", "SERVICE_CHARGE_RECEIVED_FROM_TENANT"] },
      direction: "INCOMING",
      date: { gte: start, lt: end },
      rentPayment: tenantLeaseId ? { tenantLeaseId } : { isNot: null },
    },
    orderBy: { date: "asc" },
    select: {
      amount: true,
      date: true,
      rentPayment: {
        select: {
          month: true,
          tenantLeaseId: true,
          tenantLease: { select: { tenant: { select: { name: true } }, unit: { select: { label: true } } } },
        },
      },
    },
  });
  return rows.flatMap(({ amount, date, rentPayment }) => rentPayment ? [{
    leaseId: rentPayment.tenantLeaseId,
    tenantName: rentPayment.tenantLease.tenant.name,
    unitLabel: rentPayment.tenantLease.unit.label,
    forMonth: rentPayment.month,
    amount: Number(amount),
    paidOn: date,
  }] : []);
}

// Bill money (electricity and the like) that arrived in `month`. It is not rent, so the rent
// page shows it on its own line beside the rent figure.
export async function getBillCash(month: string, tenantLeaseId?: string) {
  const { start, end } = resolveListMonth(month);
  const { _sum } = await prisma.transaction.aggregate({
    where: {
      type: { in: ["UTILITY_REIMBURSEMENT_FROM_TENANT", "UTILITY_PROFIT_FROM_TENANT"] },
      direction: "INCOMING",
      date: { gte: start, lt: end },
      tenantLeaseId,
    },
    _sum: { amount: true },
  });
  return Number(_sum.amount ?? 0);
}
