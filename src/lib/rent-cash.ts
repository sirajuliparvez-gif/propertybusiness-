// Rent money by the day it arrived. The money pages count income on that day, so the rent page
// shows the same total for a month, whichever months' rent the money paid for.
export type RentReceipt = { forMonth: string; amount: number; paidOn: Date };

const cents = (rows: { amount: number }[]) => rows.reduce((sum, row) => sum + Math.round(row.amount * 100), 0);

export function splitRentCash(rows: RentReceipt[], month: string) {
  const current = cents(rows.filter((row) => row.forMonth === month));
  const earlier = cents(rows.filter((row) => row.forMonth < month));
  const later = cents(rows.filter((row) => row.forMonth > month));
  return { total: (current + earlier + later) / 100, current: current / 100, earlier: earlier / 100, later: later / 100 };
}

export type RentCash = ReturnType<typeof splitRentCash>;

// One line per rent month and day: two payments of the same month on one day, or one payment
// over several shops, read as a single amount.
export function summarizeReceipts(rows: RentReceipt[], dayKey: (date: Date) => string): RentReceipt[] {
  const groups = new Map<string, RentReceipt[]>();
  for (const row of rows) {
    const key = `${row.forMonth}|${dayKey(row.paidOn)}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, group]) => ({ ...group[0], amount: cents(group) / 100 }));
}
