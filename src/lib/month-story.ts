import type { OwnerExpenseKey, OwnerIncomeKey, OwnerOutsideKey } from "@/lib/owner-report";

// One month told in the order the money moves: rent comes in, the market owners, staff, bills and
// other costs are paid, and what is left is the profit. Then why the cash in hand is not the same
// figure: deposits, tenants' bill money and what the owner took are neither earned nor spent.

export const CASH_STEP_KEYS = ["withdrawal", "tenantAdvance", "landlordAdvance", "bills", "hotelDeposit", "rest"] as const;
export type CashStepKey = (typeof CASH_STEP_KEYS)[number];

const toPaisa = (amount: number) => Math.round(amount * 100);

export function cashSteps({ opening, closing, profit, outside, ourBillShare }: {
  opening: number;
  closing: number;
  profit: number;
  outside: Record<OwnerOutsideKey, number>;
  // Our own part of tenants' bills: a cost already, but its money only moves when the office is paid.
  ourBillShare: number;
}) {
  const p = Object.fromEntries(Object.entries(outside).map(([key, amount]) => [key, toPaisa(amount)])) as Record<OwnerOutsideKey, number>;
  const steps = {
    withdrawal: -p.withdrawal,
    tenantAdvance: p.advanceReceived - p.advanceRefunded,
    landlordAdvance: p.advanceFromLandlord - p.advanceToLandlord,
    bills: p.billPaidBack - p.billPaidOut + toPaisa(ourBillShare),
    hotelDeposit: p.hotelDepositReceived - p.hotelDepositRefunded,
  };
  const known = Object.values(steps).reduce((sum, value) => sum + value, 0);
  // Always adds up to the cash report's closing figure: anything not named above is shown, not hidden.
  const rest = toPaisa(closing) - toPaisa(opening) - toPaisa(profit) - known;
  return CASH_STEP_KEYS
    .map((key) => ({ key, amount: (key === "rest" ? rest : steps[key]) / 100 }))
    .filter((step) => step.amount !== 0);
}

// The lines with money in them, and the names of those without, for one short sentence.
export function splitByMoney<K extends OwnerIncomeKey | OwnerExpenseKey>(keys: readonly K[], amounts: Record<K, number>) {
  return {
    lines: keys.filter((key) => amounts[key] !== 0).map((key) => ({ key, amount: amounts[key] })),
    empty: keys.filter((key) => amounts[key] === 0),
  };
}
