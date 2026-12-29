import { getTranslations } from "next-intl/server";
import { resolveListMonth, listMonthOptions } from "@/lib/list-month";
import { dhakaISO } from "@/lib/dhaka-time";
import { prisma } from "@/lib/prisma";
import { EXPENSE_CATEGORY_KEYS } from "@/lib/expense-category";
import { EXPENSE_TYPES, isIncome, isServiceTaxPayment } from "@/lib/finance-types";
import { isDirectlyEditableTransactionType } from "@/lib/transaction-edit";

export async function getAllTransactionsData(requestedMonth?: string) {
  const scope = resolveListMonth(requestedMonth);
  const office = (await getTranslations("Properties"))("officeShortLabel");
  const [transactions, filterRows] = await Promise.all([prisma.transaction.findMany({
    where: scope.selectedMonth ? { date: { gte: scope.start, lt: scope.end } } : undefined,
    orderBy: { date: "desc" },
    select: {
      id: true,
      type: true,
      direction: true,
      amount: true,
      method: true,
      notes: true,
      date: true,
      propertyId: true,
      property: { select: { name: true } },
      unit: { select: { label: true } },
      tenantLease: { select: { tenant: { select: { id: true, name: true } } } },
      payrollRecord: { select: { employee: { select: { id: true, name: true } } } },
      guestStay: { select: { id: true, guestName: true } },
      rentPaymentId: true,
      paymentReceiptId: true,
      payrollRecordId: true,
      utilityBillId: true,
      utilityBill: { select: { type: true } },
      expenseVoucher: { select: { id: true } },
      expenseCategory: true,
      ownerRentPaymentId: true,
      tenantLeaseId: true,
      guestStayId: true,
    },
  }), scope.selectedMonth ? prisma.transaction.findMany({
    orderBy: { date: "desc" },
    // Month/property options need only lightweight metadata across history,
    // never the tenant, payroll, guest or notes details of unrelated months.
    select: { date: true, propertyId: true, property: { select: { name: true } } },
  }) : Promise.resolve(null)]);

  const rows = transactions.map((t) => {
    const isServiceTax = isServiceTaxPayment(t.type, t.utilityBill?.type);
    const isIncomeRow = isIncome(t.type, t.utilityBill?.type);
    const isProfitAffecting = isIncomeRow || (EXPENSE_TYPES as readonly string[]).includes(t.type);
    return {
      id: t.id,
      type: t.type,
      direction: t.direction,
      amount: Number(t.amount),
      method: t.method,
      notes: t.notes,
      date: t.date,
      propertyId: t.propertyId,
      // Office expenses and the salaries of company staff belong to no market.
      propertyName: t.property?.name ?? office,
      unitLabel: t.unit?.label ?? null,
      relatedName:
        t.tenantLease?.tenant.name ?? t.payrollRecord?.employee.name ?? t.guestStay?.guestName ?? null,
      isProfitAffecting,
      isServiceTax,
      billType: t.utilityBill?.type ?? null,
      expenseCategory: t.expenseCategory,
      isIncomeRow,
      canEditDirectly:
        isDirectlyEditableTransactionType(t.type) &&
        !(
          t.rentPaymentId ||
          t.payrollRecordId ||
          t.utilityBillId ||
          t.ownerRentPaymentId ||
          t.tenantLeaseId ||
          t.guestStayId
        ),
      reversal: reversalKind(t),
      voucherHref: t.expenseVoucher ? `/transactions/vouchers/${t.expenseVoucher.id}` : null,
      receiptHref: t.paymentReceiptId && t.tenantLeaseId
        ? `/tenants/${t.tenantLeaseId}/receipts/${t.paymentReceiptId}`
        : null,
      sourceHref: t.tenantLease?.tenant.id
        ? `/tenants/${t.tenantLease.tenant.id}`
        : t.payrollRecord?.employee.id
          ? `/employees/${t.payrollRecord.employee.id}`
          : t.utilityBillId
            ? "/utility-bills"
            : t.guestStayId
              ? "/guest-stays"
              : t.propertyId
                ? `/properties/${t.propertyId}`
                : null,
    };
  });

  const scopedRows = rows;
  const totalIncome = scopedRows
    .filter((r) => r.isIncomeRow)
    .reduce((sum, r) => sum + r.amount, 0);
  const totalExpense = scopedRows
    .filter((r) => (EXPENSE_TYPES as readonly string[]).includes(r.type))
    .reduce((sum, r) => sum + r.amount, 0);

  const properties = Array.from(
    new Map(filterRows
      ? filterRows.map((row) => [row.propertyId, row.property?.name ?? office] as const)
      : rows.map((row) => [row.propertyId, row.propertyName] as const)),
    ([id, name]) => ({ id, name })
  );

  return {
    transactions: scopedRows,
    selectedMonth: scope.selectedMonth,
    currentMonth: scope.currentMonth,
    availableMonths: listMonthOptions((filterRows ?? rows).map((row) => dhakaISO(row.date).slice(0, 7)), scope.currentMonth, scope.selectedMonth),
    totalIncome,
    totalExpense,
    net: totalIncome - totalExpense,
    entryCount: scopedRows.length,
    properties,
  };
}

export type AllTransactionsData = Awaited<ReturnType<typeof getAllTransactionsData>>;

export async function getPropertyUnitOptions() {
  const properties = await prisma.property.findMany({
    where: { deletedAt: null },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      unitTypes: {
        select: {
          label: true,
          units: { select: { id: true, label: true } },
        },
      },
    },
  });

  return properties.map((p) => ({
    id: p.id,
    name: p.name,
    units: p.unitTypes.flatMap((ut) =>
      ut.units.map((u) => ({ id: u.id, label: u.label, unitTypeLabel: ut.label }))
    ),
  }));
}

// Kinds of expense the users named themselves, to offer again in the form.
export async function getOwnExpenseCategories() {
  const rows = await prisma.transaction.findMany({
    where: { type: { in: ["MAINTENANCE_EXPENSE", "OTHER"] }, expenseCategory: { notIn: EXPENSE_CATEGORY_KEYS } },
    distinct: ["expenseCategory"],
    select: { expenseCategory: true },
  });
  return rows.flatMap((row) => row.expenseCategory ?? []).sort((a, b) => a.localeCompare(b, "bn"));
}

export type PropertyUnitOptions = Awaited<ReturnType<typeof getPropertyUnitOptions>>;

const UTILITY_PAYMENT_TYPES = ["UTILITY_REIMBURSEMENT_FROM_TENANT", "UTILITY_PROFIT_FROM_TENANT", "UTILITY_EXPENSE"];

// Which payments an admin may take back from the Transactions page: salary payments, rent paid to a
// market's owner, and utility payments — including ones taken on a printed bill's receipt, whose
// tally the reversal keeps in step.
function reversalKind(
  t: { type: string; payrollRecordId: string | null; utilityBillId: string | null; ownerRentPaymentId: string | null },
): "salary" | "utility" | "ownerRent" | null {
  if (t.type === "PAYROLL_EXPENSE" && t.payrollRecordId) return "salary";
  if (t.type === "RENT_PAID_TO_OWNER" && t.ownerRentPaymentId) return "ownerRent";
  if (UTILITY_PAYMENT_TYPES.includes(t.type) && t.utilityBillId) return "utility";
  return null;
}
