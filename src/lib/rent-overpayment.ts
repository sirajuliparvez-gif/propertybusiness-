// When a tenant hands over more than the month being collected, the extra is not lost:
// it goes to that month first, then to any older month still owing (oldest first), then
// to the coming months as advance. Every figure is in whole cents so the rows pass the
// same checks recordMultiMonthRentPayment applies.
export type MonthBalance = { month: string; remainingCents: number };

export function spreadRentPayment(billMonth: string, receivedCents: number, balances: MonthBalance[]) {
  const open = balances.filter(({ remainingCents }) => remainingCents > 0);
  const order = [
    ...open.filter(({ month }) => month === billMonth),
    ...open.filter(({ month }) => month < billMonth).sort((a, b) => a.month.localeCompare(b.month)),
    ...open.filter(({ month }) => month > billMonth).sort((a, b) => a.month.localeCompare(b.month)),
  ];
  let left = Math.max(0, Math.round(receivedCents));
  const rows: { month: string; amountCents: number }[] = [];
  for (const { month, remainingCents } of order) {
    if (left <= 0) break;
    const amountCents = Math.min(left, remainingCents);
    rows.push({ month, amountCents });
    left -= amountCents;
  }
  return { rows, leftoverCents: left };
}

// "5000" for whole taka, "5000.50" otherwise — the form's amount format.
export function centsToAmount(cents: number) {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}
