import { expenseCategoryLabel } from "@/lib/expense-category";
import { isServiceTaxPayment } from "@/lib/finance-types";

export const transactionTypeLabels: Record<string, string> = {
  RENT_RECEIVED_FROM_TENANT: "transactionTypeRentReceived", RENT_PAID_TO_OWNER: "transactionTypeRentPaidToOwner",
  DOWNPAYMENT_PAID_TO_OWNER: "transactionTypeDownpaymentPaidToOwner", DOWNPAYMENT_RECEIVED_FROM_TENANT: "transactionTypeDownpaymentReceivedFromTenant",
  DOWNPAYMENT_REFUND_TO_TENANT: "transactionTypeDownpaymentRefundToTenant", DOWNPAYMENT_REFUND_FROM_OWNER: "transactionTypeDownpaymentRefundFromOwner",
  UTILITY_REIMBURSEMENT_FROM_TENANT: "transactionTypeUtilityReimbursement", UTILITY_PROFIT_FROM_TENANT: "transactionTypeUtilityProfit",
  SERVICE_CHARGE_RECEIVED_FROM_TENANT: "transactionTypeServiceCharge", GUEST_STAY_PAYMENT_RECEIVED: "transactionTypeGuestStayPayment",
  GUEST_DEPOSIT_REFUND: "transactionTypeGuestDepositRefund", GUEST_DEPOSIT_RECEIVED: "transactionTypeGuestDepositReceived", PAYROLL_EXPENSE: "transactionTypePayrollExpense",
  UTILITY_EXPENSE: "transactionTypeUtilityExpense", UTILITY_BILL_PAID: "transactionTypeUtilityBillPaid", MAINTENANCE_EXPENSE: "expenseTypeMaintenance", OTHER: "expenseTypeOther", OWNER_WITHDRAWAL: "transactionTypeOwnerWithdrawal",
};

export const utilityTypeLabels: Record<string, string> = {
  ELECTRICITY: "utilityTypeElectricity", GAS: "utilityTypeGas", WATER: "utilityTypeWater", WASTE: "utilityTypeWaste",
  SECURITY: "utilityTypeSecurity", OTHER: "utilityTypeOther", SERVICE_TAX: "utilityTypeServiceTax",
};

// What an entry is called wherever entries are listed: an expense by its own category, a payment to
// the utility office with the bill it paid, everything else by its type.
export function transactionLabel(
  t: (key: string) => string,
  { type, expenseCategory, billType }: { type: string; expenseCategory?: string | null; billType?: string | null },
) {
  if (isServiceTaxPayment(type, billType)) return t("utilityTypeServiceTax");
  const name = t(transactionTypeLabels[type] ?? "expenseTypeOther");
  if (!expenseCategory) return name;
  if (type === "UTILITY_BILL_PAID" || type === "UTILITY_EXPENSE") return `${name} · ${t(utilityTypeLabels[expenseCategory] ?? "utilityTypeOther")}`;
  return expenseCategoryLabel(t, expenseCategory);
}
