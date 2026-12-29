// The one definition of "real operating income / expense" shared by the
// dashboard, transactions, reports and charts — so the same month can never
// show different totals on different pages.
//
// Only these types are real income/expense. Everything else (downpayment
// movements in every direction, utility bill reimbursement, guest deposit
// refund, tenants' bill money handed to the utility office) is a pass-through/balance-sheet item: money changing hands, not
// money earned or spent. Those still appear as full rows in the ledger table,
// just not in the KPI sums. GUEST_STAY_PAYMENT_RECEIVED is real hotel revenue,
// SERVICE_CHARGE_RECEIVED_FROM_TENANT a real optional fee, and
// UTILITY_PROFIT_FROM_TENANT (tenant paid more than the actual bill) real
// income, as is service tax. UTILITY_EXPENSE is only created for a bill the company pays itself,
// so it's a real cost — the plain tenant reimbursement stays excluded.
export const INCOME_TYPES = [
  "RENT_RECEIVED_FROM_TENANT",
  "GUEST_STAY_PAYMENT_RECEIVED",
  "SERVICE_CHARGE_RECEIVED_FROM_TENANT",
  "UTILITY_PROFIT_FROM_TENANT",
] as const;

export const EXPENSE_TYPES = [
  "RENT_PAID_TO_OWNER",
  "PAYROLL_EXPENSE",
  "UTILITY_EXPENSE",
  "MAINTENANCE_EXPENSE",
  "OTHER",
] as const;

// Service tax is collected like a utility bill (same transaction type), but unlike a utility
// reimbursement it is the company's own income.
export function isServiceTaxPayment(type: string, billType: string | null | undefined) {
  return type === "UTILITY_REIMBURSEMENT_FROM_TENANT" && billType === "SERVICE_TAX";
}

// Database filter for the same rows, to add beside INCOME_TYPES.
export const SERVICE_TAX_PAYMENT_WHERE = {
  type: "UTILITY_REIMBURSEMENT_FROM_TENANT", utilityBill: { type: "SERVICE_TAX" },
} as const;

// The bill's type is asked for on purpose, so a query cannot forget service tax.
export function isIncome(type: string, billType: string | null | undefined) {
  return (INCOME_TYPES as readonly string[]).includes(type) || isServiceTaxPayment(type, billType);
}

export function isExpenseType(type: string) {
  return (EXPENSE_TYPES as readonly string[]).includes(type);
}
