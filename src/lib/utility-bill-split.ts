import { joinMethods } from "@/lib/payment-method";

// A UtilityBill's paidAmount can come from up to three different
// Transactions once payUtilityBill supports splitting a single bill between
// the tenant's own reimbursement, whatever the company wrote off as its own
// cost, and — when the tenant paid more than the actual bill — the company's
// profit on top (see payUtilityBill in actions/utility-bills.ts). This
// derives that split, and every way the money came, from
// whatever transactions are actually linked to the bill.
export function splitUtilityBillTransactions(
  transactions: { type: string; amount: number; method: string | null }[]
) {
  let collectedFromTenant = 0;
  let companyAbsorbedAmount = 0;
  let profitAmount = 0;
  const methods: (string | null)[] = [];
  for (const t of transactions) {
    if (t.type === "UTILITY_REIMBURSEMENT_FROM_TENANT") {
      collectedFromTenant += t.amount;
      methods.push(t.method);
    } else if (t.type === "UTILITY_PROFIT_FROM_TENANT") {
      collectedFromTenant += t.amount;
      profitAmount += t.amount;
      methods.push(t.method);
    } else if (t.type === "UTILITY_EXPENSE") {
      companyAbsorbedAmount += t.amount;
      methods.push(t.method);
    }
  }
  return { collectedFromTenant, companyAbsorbedAmount, profitAmount, method: joinMethods(methods) };
}
