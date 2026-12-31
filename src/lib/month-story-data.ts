import { dhakaISO } from "@/lib/dhaka-time";
import { getAllStaffData } from "@/lib/employees-data";
import { resolveListMonth } from "@/lib/list-month";
import { getOwnerRentLeftWithEarlier } from "@/lib/market-owner-rent-data";
import { cashSteps, splitByMoney } from "@/lib/month-story";
import { getMonthlyRentReport } from "@/lib/monthly-rent-report-data";
import { getMonthlySalaryReport } from "@/lib/monthly-salary-report-data";
import { openingTransactionBalance } from "@/lib/monthly-transaction-report";
import { OWNER_EXPENSE_KEYS, OWNER_INCOME_KEYS, summarizeOwnerReport } from "@/lib/owner-report";
import { paymentMonthRange, previousPaymentMonth } from "@/lib/payment-month";
import { prisma } from "@/lib/prisma";
import { getRentArrearsReport } from "@/lib/rent-arrears-report-data";
import { OUR_BILL_SHARE } from "@/lib/utility-office";

const sum = (amounts: number[]) => amounts.reduce((total, amount) => total + Math.round(amount * 100), 0) / 100;

// Everything the one-page month report says. Each figure comes from the same source as the page it
// opens, so the two never differ.
export async function getMonthStory(requestedMonth?: string) {
  const scope = resolveListMonth(requestedMonth);
  const month = scope.selectedMonth ?? scope.currentMonth;
  const { start, end } = scope;
  const [transactions, before, first, properties, rent, arrears, landlords, salary, staff, unpaidBills] = await Promise.all([
    prisma.transaction.findMany({
      where: { date: { gte: start, lt: end } },
      select: {
        type: true, direction: true, method: true, amount: true, date: true, propertyId: true, utilityBillId: true,
        property: { select: { name: true } }, utilityBill: { select: { type: true } },
      },
    }),
    prisma.transaction.groupBy({ by: ["direction"], orderBy: { direction: "asc" }, where: { date: { lt: start }, NOT: OUR_BILL_SHARE }, _sum: { amount: true } }),
    prisma.transaction.findFirst({ orderBy: { date: "asc" }, select: { date: true } }),
    prisma.property.findMany({ where: { deletedAt: null }, select: { id: true } }),
    getMonthlyRentReport(month),
    getRentArrearsReport({ to: previousPaymentMonth(month) }),
    getOwnerRentLeftWithEarlier(month),
    getMonthlySalaryReport(month),
    getAllStaffData(),
    prisma.utilityBill.findMany({
      where: { month: { lte: month }, status: { in: ["UNPAID", "PARTIAL"] } },
      select: { amount: true, paidAmount: true, paidByCompany: true },
    }),
  ]);

  const summary = summarizeOwnerReport(transactions.map((t) => ({
    type: t.type, amount: Number(t.amount), date: t.date, propertyId: t.propertyId,
    propertyName: t.property?.name ?? null, billType: t.utilityBill?.type ?? null,
  })), [month]);

  // Cash as the money in and out report counts it.
  const isOurShare = (t: (typeof transactions)[number]) => t.type === OUR_BILL_SHARE.type && t.method === null && t.utilityBillId !== null;
  const opening = openingTransactionBalance(before.map((group) => ({ direction: group.direction, amount: Number(group._sum?.amount ?? 0) })));
  const moved = openingTransactionBalance(transactions.filter((t) => !isOurShare(t)).map((t) => ({ direction: t.direction, amount: Number(t.amount) })));
  const closing = sum([opening, moved]);
  const ourBillShare = sum(transactions.filter(isOurShare).map((t) => Number(t.amount)));

  const rentThisMonth = rent.totals.remaining;
  const rentEarlier = sum(arrears.rows.flatMap((tenant) => tenant.months.filter((entry) => entry.month < month).map((entry) => entry.remaining)));
  const billsLeft = (ours: boolean) => sum(unpaidBills.filter((bill) => bill.paidByCompany === ours)
    .map((bill) => Math.max(0, Number(bill.amount) - Number(bill.paidAmount))));
  const landlordNow = sum(landlords.map((market) => market.left));
  const landlordEarlier = sum(landlords.map((market) => market.earlier));
  const salaryNow = salary.totals.remaining;
  const salaryEarlier = sum(staff.staff.flatMap((person) => person.overdueMonths.filter((entry) => entry.month < month).map((entry) => entry.gap)));

  const firstMonth = first ? dhakaISO(first.date).slice(0, 7) : scope.currentMonth;
  const history = firstMonth <= scope.currentMonth ? paymentMonthRange(firstMonth, scope.currentMonth, 600) : [];

  return {
    month,
    months: [...new Set([month, scope.currentMonth, ...history])].sort().reverse(),
    isCurrentMonth: month === scope.currentMonth,
    income: { total: summary.incomeTotal, ...splitByMoney(OWNER_INCOME_KEYS, summary.income) },
    expense: { total: summary.expenseTotal, ...splitByMoney(OWNER_EXPENSE_KEYS, summary.expense) },
    profit: summary.profit,
    // This month's rent: what was due and what of it is paid, whenever it was handed over.
    rent: { due: rent.totals.due, settled: rent.totals.settled },
    cash: { opening, closing, steps: cashSteps({ opening, closing, profit: summary.profit, outside: summary.outside, ourBillShare }) },
    toGet: {
      rentThisMonth, rentEarlier, bills: billsLeft(false),
      total: sum([rentThisMonth, rentEarlier, billsLeft(false)]),
    },
    toPay: {
      landlords: { now: landlordNow, earlier: landlordEarlier, total: sum([landlordNow, landlordEarlier]), markets: landlords.length },
      salary: { now: salaryNow, earlier: salaryEarlier, total: sum([salaryNow, salaryEarlier]) },
      bills: billsLeft(true),
      total: sum([landlordNow, landlordEarlier, salaryNow, salaryEarlier, billsLeft(true)]),
    },
    markets: summary.markets,
    // Markets on the list with no money in or out this month.
    quietMarkets: properties.filter((property) => !summary.markets.some((market) => market.id === property.id)).length,
  };
}

export type MonthStory = Awaited<ReturnType<typeof getMonthStory>>;
