import { LEDGER_START_MONTH } from "@/lib/rent-ledger";
import { paymentMonthRange } from "@/lib/payment-month";
import { remainingAmount } from "@/lib/payment-progress";

// The rent the company pays each market's (land) owner, month by month.
// One set of rules for the page, the dashboard and the action that saves a payment.

export type OwnerRentRow = { agreementId: string; month: string; unitId: string | null; dueAmount: number; paidAmount: number };
export type OwnerAgreement = {
  id: string;
  startMonth: string;
  endMonth: string | null;
  active: boolean;
  // null: the rent is set shop by shop, see `shopRent`.
  fixedRent: number | null;
};
export type OwnerRentMonth = { month: string; agreementId: string; due: number; paid: number; left: number };

const add = (values: number[]) => Math.round(values.reduce((sum, value) => sum + value, 0) * 100) / 100;

// The agreement a month's rent belongs to. When one was renewed inside the month the newer one counts,
// so the month is never owed twice.
export function agreementForMonth<A extends OwnerAgreement>(agreements: A[], month: string): A | null {
  return agreements
    // An ended agreement with no end date written is left out: there is no telling when it ended.
    .filter((a) => a.startMonth <= month && (a.active || (a.endMonth != null && a.endMonth >= month)))
    .sort((a, b) => Number(b.active) - Number(a.active) || b.startMonth.localeCompare(a.startMonth))[0] ?? null;
}

// What one month comes to. A month already written down keeps the rent it was written with, so a
// later rent change does not reopen it. Money paid shop by shop counts toward the same month.
export function ownerRentOfMonth(agreementId: string, rent: number, monthRows: OwnerRentRow[]) {
  const whole = monthRows.find((row) => row.agreementId === agreementId && row.unitId === null);
  const paid = add(monthRows.map((row) => row.paidAmount));
  const due = Math.max(whole ? whole.dueAmount : rent, paid);
  return { due, paid, left: remainingAmount(due, paid) };
}

// Every month from the start of the accounts to now, oldest first, for one market.
export function ownerRentMonths({ agreements, shopRent, rows, currentMonth }: {
  agreements: OwnerAgreement[];
  shopRent: number;
  rows: OwnerRentRow[];
  currentMonth: string;
}): OwnerRentMonth[] {
  if (currentMonth < LEDGER_START_MONTH) return [];
  return paymentMonthRange(LEDGER_START_MONTH, currentMonth, 600).flatMap((month) => {
    const agreement = agreementForMonth(agreements, month);
    if (!agreement) return [];
    return [{
      month,
      agreementId: agreement.id,
      ...ownerRentOfMonth(agreement.id, agreement.fixedRent ?? shopRent, rows.filter((row) => row.month === month)),
    }];
  });
}

export type OwnerRentGroup = "due" | "older" | "done" | "notSet";

// Where a market sits in the list for the chosen month: still to pay, this month paid but earlier
// months owing, all paid, or no rent set yet.
export function ownerRentGroup({ due, left, olderLeft }: { due: number; left: number; olderLeft: number }): OwnerRentGroup {
  if (left > 0) return "due";
  if (olderLeft > 0) return "older";
  return due > 0 ? "done" : "notSet";
}
