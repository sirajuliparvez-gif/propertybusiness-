import { addMonthsToMonthStr } from "@/lib/rent-balances";
import { LEDGER_START_MONTH } from "@/lib/rent-ledger";

// How far a tenant has paid, for the "take money" button: the last month before the first month
// that still owes something, rent or a bill. Every month up to it is fully paid. Months paid
// ahead stretch it past this month.
// A button for month M turns grey when M is no later than this (see isPaidFor). So in December,
// with November paid and December not, the Rent page's November view shows grey and its
// December view does not.
// null when not even the first month is paid, and when nothing is owed at all (a lease with no
// rent): then there is no month to name.
// `owedMonths` are the months still owing rent as the money form works them out
// (multiMonthBalances, up to 36 months ahead), so the button and the form agree.
// `billMonths` are the months of the tenant's unpaid bills, picked the way the form picks them
// (see tenantUtilityArrearsWhere).
export function rentPaidThrough({ owedMonths, billMonths, startMonth }: {
  owedMonths: string[];
  billMonths: string[];
  startMonth: string;
}): string | null {
  const firstOwed = [...owedMonths, ...billMonths].sort()[0];
  if (!firstOwed) return null;
  const through = addMonthsToMonthStr(firstOwed, -1);
  const firstTracked = startMonth > LEDGER_START_MONTH ? startMonth : LEDGER_START_MONTH;
  return through >= firstTracked ? through : null;
}

// One row for several shops of one tenant: only as far as the shop that paid least far.
export function sharedPaidThrough(values: (string | null | undefined)[]): string | null {
  if (!values.length || values.some((value) => !value)) return null;
  return (values as string[]).sort()[0];
}

// The button for `month` is done when everything up to that month is paid.
export function isPaidFor(paidThrough: string | null | undefined, month: string) {
  return !!paidThrough && paidThrough >= month;
}

// What is left to take once everything up to `paidThrough` is paid, for the "already taken"
// warning: the next month owed if it has already come (`late` once its rent is past due, so the
// warning is red only then), otherwise rent in advance for the month after `paidThrough`.
export function nextToTake(paidThrough: string, currentMonth: string, isPastDue: (month: string) => boolean) {
  const month = addMonthsToMonthStr(paidThrough, 1);
  return month <= currentMonth ? { month, owed: true, late: isPastDue(month) } : { month, owed: false, late: false };
}

export type RentTaken = { forMonth: string; amount: number; paidOn: Date };

// The rent to show before taking `month`'s own rent: earlier months' rent that came in this same
// calendar month. Rent is usually taken a month late, so in December, after November's came in,
// taking December's too is asked about first. Asked only when `month` is this month and every
// earlier month is paid (`paidThrough` is the month before), so collecting old dues is not
// mistaken for it.
export function rentTakenQuestion({ month, thisMonth, paidThrough, receipts }: {
  month: string;
  thisMonth: string;
  paidThrough: string | null | undefined;
  receipts: RentTaken[];
}): RentTaken[] {
  if (month !== thisMonth || paidThrough !== addMonthsToMonthStr(month, -1)) return [];
  return earlierRentTaken(receipts, month);
}

// Rent for earlier months that already came in during `month` itself, one line per month it was
// for, oldest first.
// `receipts` are the rent payments that arrived in `month` (any month's rent, see getRentReceipts).
export function earlierRentTaken(receipts: RentTaken[], month: string): RentTaken[] {
  const byMonth = new Map<string, { cents: number; paidOn: Date }>();
  for (const receipt of receipts) {
    if (receipt.forMonth >= month) continue;
    const paidOn = new Date(receipt.paidOn);
    const seen = byMonth.get(receipt.forMonth);
    byMonth.set(receipt.forMonth, {
      cents: (seen?.cents ?? 0) + Math.round(receipt.amount * 100),
      paidOn: seen && seen.paidOn > paidOn ? seen.paidOn : paidOn,
    });
  }
  return [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([forMonth, { cents, paidOn }]) => ({ forMonth, amount: cents / 100, paidOn }));
}
