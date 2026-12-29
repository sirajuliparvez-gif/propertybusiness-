import { dhakaMonthKey, dhakaNow } from "@/lib/dhaka-time";
import { isPaymentMonth, previousPaymentMonth } from "@/lib/payment-month";
import { prisma } from "@/lib/prisma";
import { compareUnitLabels } from "@/lib/unit-label-key";
import { OFFICE_PAYMENT_TYPES, officeBillSummary } from "@/lib/utility-office";

export async function getUtilityOffice(requestedMonth?: string) {
  const currentMonth = dhakaMonthKey(dhakaNow());
  const month = isPaymentMonth(requestedMonth) && requestedMonth <= currentMonth ? requestedMonth : currentMonth;
  const [properties, billMonths, paidMonths, tenantMoney, payments] = await Promise.all([
    prisma.property.findMany({ where: { deletedAt: null }, select: { id: true, name: true } }),
    prisma.utilityBill.findMany({ distinct: ["month"], select: { month: true } }),
    prisma.transaction.findMany({ where: { billMonth: { not: null } }, distinct: ["billMonth"], select: { billMonth: true } }),
    // Service charge is the company's own money, never owed to a utility office.
    prisma.transaction.findMany({
      where: {
        type: { in: ["UTILITY_REIMBURSEMENT_FROM_TENANT", "UTILITY_EXPENSE"] },
        utilityBill: { month, type: { not: "SERVICE_TAX" } },
      },
      select: { type: true, amount: true, propertyId: true },
    }),
    prisma.transaction.findMany({
      where: { type: { in: [...OFFICE_PAYMENT_TYPES] }, utilityBillId: null, billMonth: month },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      select: {
        id: true, type: true, expenseCategory: true, amount: true, date: true, method: true, notes: true, propertyId: true,
        property: { select: { name: true } }, recordedBy: { select: { name: true } },
      },
    }),
  ]);
  const sorted = properties.sort((a, b) => compareUnitLabels(a.name, b.name));
  const names = new Map(payments.map((row) => [row.propertyId, row.property?.name ?? null]));
  for (const property of sorted) names.set(property.id, property.name);
  const rows = (list: { amount: unknown; propertyId: string | null }[]) => list.map((row) => ({ propertyId: row.propertyId, amount: Number(row.amount) }));
  const markets = officeBillSummary({
    collected: rows(tenantMoney.filter((row) => row.type === "UTILITY_REIMBURSEMENT_FROM_TENANT")),
    paid: rows(payments.filter((row) => row.type === "UTILITY_BILL_PAID")),
    ownCost: rows([...tenantMoney, ...payments].filter((row) => row.type === "UTILITY_EXPENSE")),
  }).map((row) => ({ ...row, name: row.propertyId ? names.get(row.propertyId) ?? null : null }))
    // Markets in their own order, the office last.
    .sort((a, b) => a.name && b.name ? compareUnitLabels(a.name, b.name) : a.name ? -1 : b.name ? 1 : 0);
  const months = [...new Set([
    month, currentMonth, previousPaymentMonth(currentMonth),
    ...billMonths.map((row) => row.month), ...paidMonths.flatMap((row) => row.billMonth ?? []),
  ])].filter((value) => value <= currentMonth).sort().reverse();
  return {
    month, currentMonth, months, properties: sorted, markets,
    payments: payments.map((row) => ({ ...row, amount: Number(row.amount) })),
  };
}
