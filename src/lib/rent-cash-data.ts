import { resolveListMonth } from "@/lib/list-month";
import { prisma } from "@/lib/prisma";

// Every rent payment that arrived in `month`, tenants who have since left included.
// `tenantLeaseId`: one lease, or a few (only theirs are loaded); none for every lease.
export async function getRentReceipts(month: string, tenantLeaseId?: string | string[]) {
  const { start, end } = resolveListMonth(month);
  const rows = await prisma.transaction.findMany({
    where: {
      type: { in: ["RENT_RECEIVED_FROM_TENANT", "SERVICE_CHARGE_RECEIVED_FROM_TENANT"] },
      direction: "INCOMING",
      date: { gte: start, lt: end },
      rentPayment: tenantLeaseId
        ? { tenantLeaseId: Array.isArray(tenantLeaseId) ? { in: tenantLeaseId } : tenantLeaseId }
        : { isNot: null },
    },
    orderBy: { date: "asc" },
    select: {
      amount: true,
      date: true,
      rentPayment: {
        select: {
          month: true,
          tenantLeaseId: true,
          tenantLease: {
            select: {
              tenant: { select: { name: true } },
              unit: { select: { label: true, unitType: { select: { property: { select: { id: true, name: true } } } } } },
            },
          },
        },
      },
    },
  });
  return rows.flatMap(({ amount, date, rentPayment }) => rentPayment ? [{
    leaseId: rentPayment.tenantLeaseId,
    tenantName: rentPayment.tenantLease.tenant.name,
    unitLabel: rentPayment.tenantLease.unit.label,
    propertyId: rentPayment.tenantLease.unit.unitType.property.id,
    propertyName: rentPayment.tenantLease.unit.unitType.property.name,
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

// Bill money that arrived in `month`, one row per payment, with the shop it came from. The
// reports show it in its own column beside the rent. A payment not tied to a tenant is left out.
export async function getBillReceipts(month: string) {
  const { start, end } = resolveListMonth(month);
  const lease = {
    select: {
      id: true,
      tenant: { select: { name: true } },
      unit: { select: { label: true, unitType: { select: { property: { select: { id: true, name: true } } } } } },
    },
  } as const;
  const rows = await prisma.transaction.findMany({
    where: {
      type: { in: ["UTILITY_REIMBURSEMENT_FROM_TENANT", "UTILITY_PROFIT_FROM_TENANT"] },
      direction: "INCOMING",
      date: { gte: start, lt: end },
    },
    orderBy: { date: "asc" },
    select: {
      amount: true,
      date: true,
      tenantLease: lease,
      utilityBill: { select: { type: true, tenantLease: lease } },
    },
  });
  return rows.flatMap(({ amount, date, tenantLease, utilityBill }) => {
    const from = tenantLease ?? utilityBill?.tenantLease;
    return from ? [{
      leaseId: from.id,
      tenantName: from.tenant.name,
      unitLabel: from.unit.label,
      propertyId: from.unit.unitType.property.id,
      propertyName: from.unit.unitType.property.name,
      billType: utilityBill?.type ?? null,
      amount: Number(amount),
      paidOn: date,
    }] : [];
  });
}
