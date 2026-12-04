import { dhakaISO } from "@/lib/dhaka-time";
import { isExpenseType } from "@/lib/finance-types";

// One line per month of the all-months view, newest first. Months are Bangladesh months.
export function summarizeByMonth(rows: { date: Date; type: string; amount: number; isIncomeRow: boolean }[]) {
  const months = new Map<string, { month: string; income: number; expense: number; count: number }>();
  for (const row of rows) {
    const month = dhakaISO(row.date).slice(0, 7);
    let total = months.get(month);
    if (!total) months.set(month, total = { month, income: 0, expense: 0, count: 0 });
    total.count += 1;
    // Added in paisa so long columns of decimals stay exact.
    if (row.isIncomeRow) total.income = Math.round((total.income + row.amount) * 100) / 100;
    else if (isExpenseType(row.type)) total.expense = Math.round((total.expense + row.amount) * 100) / 100;
  }
  return [...months.values()]
    .sort((a, b) => b.month.localeCompare(a.month))
    .map((total) => ({ ...total, net: Math.round((total.income - total.expense) * 100) / 100 }));
}
