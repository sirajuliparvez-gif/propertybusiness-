import { LEDGER_START_MONTH } from "@/lib/rent-ledger";
import { paymentMonthRange } from "@/lib/payment-month";
import { remainingAmount } from "@/lib/payment-progress";
import { addMonthsToMonthStr } from "@/lib/rent-balances";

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

// Some owners are paid the running month's rent, others the month before's.
// The month whose rent falls to be paid in `month`.
export const OWNER_RENT_MONTHS_BEHIND = [0, 1] as const;
export function ownerRentMonthFor(month: string, monthsBehind: number) {
  return monthsBehind > 0 ? addMonthsToMonthStr(month, -monthsBehind) : month;
}

export type OwnerRentGroup = "due" | "older" | "done" | "notYet" | "notSet";

// Where a market sits in the list for the chosen month: still to pay, that rent paid but earlier
// months owing, all paid, nothing to pay yet (its rent month is before the accounts begin), or no
// rent set.
export function ownerRentGroup({ due, left, olderLeft, rentMonth }: { due: number; left: number; olderLeft: number; rentMonth?: string }): OwnerRentGroup {
  if (left > 0) return "due";
  if (olderLeft > 0) return "older";
  if (rentMonth && rentMonth < LEDGER_START_MONTH) return "notYet";
  return due > 0 ? "done" : "notSet";
}

// How many times money was handed over: what went at once in more than one way counts once.
export const timesPaid = (payments: { time: string }[]) => new Set(payments.map((payment) => payment.time)).size;

// One month's payments in the order they were made, each with what was still left after it and
// which time of paying it belongs to.
// `paid` can be more than the entries add up to: money saved without an entry comes first.
export function ownerRentSteps<P extends { amount: number; time: string }>({ due, paid }: { due: number; paid: number }, payments: P[]) {
  const withoutEntry = Math.max(0, add([paid, ...payments.map((payment) => -payment.amount)]));
  let sofar = withoutEntry;
  return {
    withoutEntry,
    steps: payments.map((payment, index) => {
      sofar = add([sofar, payment.amount]);
      return { ...payment, number: timesPaid(payments.slice(0, index + 1)), leftAfter: remainingAmount(due, sofar) };
    }),
  };
}
