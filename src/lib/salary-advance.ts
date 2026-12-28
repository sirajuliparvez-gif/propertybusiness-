import { nextPaymentMonth } from "@/lib/payment-month";

// Salary paid before its month has begun ("আগাম"). It is an ordinary payment toward that later
// month, so when the month comes only what is left of it is owed.

// How many months after the current one can be paid ahead.
export const SALARY_ADVANCE_MONTHS = 3;

export type SalaryMonthRecord = { month: string; dueAmount: number | null; amountPaid: number };
export type SalaryAdvanceMonth = { month: string; dueAmount: number; paidAmount: number; gap: number };

export function salaryAdvanceMonths(currentMonth: string) {
  const months: string[] = [];
  for (let month = nextPaymentMonth(currentMonth); months.length < SALARY_ADVANCE_MONTHS; month = nextPaymentMonth(month)) months.push(month);
  return months;
}

const cents = (amount: number) => Math.round(amount * 100) / 100;

export function salaryAdvance({ status, salaryAmount, joinedMonth, leftMonth, currentMonth, records }: {
  status: string;
  salaryAmount: number;
  joinedMonth: string;
  // The month of the last working day, for someone who has left.
  leftMonth: string | null;
  currentMonth: string;
  records: SalaryMonthRecord[];
}) {
  const paidMonths = records.filter((record) => record.amountPaid > 0).map((record) => ({ month: record.month, amount: record.amountPaid }));
  const taken = paidAfter(paidMonths, status === "TERMINATED" && leftMonth ? leftMonth : currentMonth);
  return {
    // Every month something was paid for, so the leaving question can count from any last day.
    paidMonths,
    // Paid for months not begun yet or, once someone has left, for months they never worked.
    advanceTaken: taken.total,
    advanceTakenMonths: taken.months,
    // Later months that can still be paid ahead, and how much of each.
    advanceMonths: status !== "ACTIVE" ? [] : salaryAdvanceMonths(currentMonth).flatMap((month): SalaryAdvanceMonth[] => {
      if (month < joinedMonth) return [];
      const record = records.find((entry) => entry.month === month);
      const dueAmount = record?.dueAmount ?? salaryAmount;
      const paidAmount = record?.amountPaid ?? 0;
      const gap = cents(dueAmount - paidAmount);
      return gap > 0 ? [{ month, dueAmount, paidAmount, gap }] : [];
    }),
  };
}

export function paidAfter(paid: { month: string; amount: number }[], lastMonth: string) {
  const months = paid.filter((entry) => entry.month > lastMonth).sort((a, b) => a.month.localeCompare(b.month));
  return { months, total: cents(months.reduce((sum, entry) => sum + entry.amount, 0)) };
}
