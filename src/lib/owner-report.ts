import { isExpenseType, isIncome, isServiceTaxPayment } from "@/lib/finance-types";
import { reportingMonthKey } from "@/lib/reporting-period";

// The owner's view of a month: what came in, what went out and what is left, using the same
// income and expense rules as the dashboard and the profit report (month = the day money moved).

export const OWNER_INCOME_KEYS = ["rent", "serviceCharge", "hotel", "overBill"] as const;
export const OWNER_EXPENSE_KEYS = ["landlordRent", "salary", "bills", "repair", "other"] as const;
// Money that moved but is neither earned nor spent.
export const OWNER_OUTSIDE_KEYS = [
  "withdrawal", "advanceReceived", "advanceRefunded", "advanceToLandlord", "advanceFromLandlord",
  "billPaidBack", "hotelDepositReceived", "hotelDepositRefunded",
] as const;

export type OwnerIncomeKey = (typeof OWNER_INCOME_KEYS)[number];
export type OwnerExpenseKey = (typeof OWNER_EXPENSE_KEYS)[number];
export type OwnerOutsideKey = (typeof OWNER_OUTSIDE_KEYS)[number];

const INCOME_GROUP: Record<string, OwnerIncomeKey> = {
  RENT_RECEIVED_FROM_TENANT: "rent",
  GUEST_STAY_PAYMENT_RECEIVED: "hotel",
  UTILITY_PROFIT_FROM_TENANT: "overBill",
  SERVICE_CHARGE_RECEIVED_FROM_TENANT: "serviceCharge",
};
const EXPENSE_GROUP: Record<string, OwnerExpenseKey> = {
  RENT_PAID_TO_OWNER: "landlordRent",
  PAYROLL_EXPENSE: "salary",
  UTILITY_EXPENSE: "bills",
  MAINTENANCE_EXPENSE: "repair",
  OTHER: "other",
};
const OUTSIDE_GROUP: Record<string, OwnerOutsideKey> = {
  OWNER_WITHDRAWAL: "withdrawal",
  DOWNPAYMENT_RECEIVED_FROM_TENANT: "advanceReceived",
  DOWNPAYMENT_REFUND_TO_TENANT: "advanceRefunded",
  DOWNPAYMENT_PAID_TO_OWNER: "advanceToLandlord",
  DOWNPAYMENT_REFUND_FROM_OWNER: "advanceFromLandlord",
  UTILITY_REIMBURSEMENT_FROM_TENANT: "billPaidBack",
  GUEST_DEPOSIT_RECEIVED: "hotelDepositReceived",
  GUEST_DEPOSIT_REFUND: "hotelDepositRefunded",
};

export const ownerExpenseKey = (type: string): OwnerExpenseKey => EXPENSE_GROUP[type] ?? "other";

export type OwnerReportRow = {
  type: string;
  amount: number;
  date: Date;
  propertyId: string | null;
  propertyName: string | null;
  billType: string | null;
};

export type OwnerMarketRow = { id: string | null; name: string | null; income: number; expense: number; profit: number };

const toPaisa = (amount: number) => Math.round(amount * 100);
const zeros = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((key) => [key, 0])) as Record<K, number>;
const inTaka = <K extends string>(values: Record<K, number>) =>
  Object.fromEntries(Object.entries(values).map(([key, paisa]) => [key, (paisa as number) / 100])) as Record<K, number>;
const total = (values: Record<string, number>) => Object.values(values).reduce((sum, value) => sum + value, 0);

// `months` are YYYY-MM keys, oldest first; the last one is the month reported on.
export function summarizeOwnerReport(rows: OwnerReportRow[], months: string[]) {
  const month = months[months.length - 1];
  const income = zeros(OWNER_INCOME_KEYS);
  const expense = zeros(OWNER_EXPENSE_KEYS);
  const outside = zeros(OWNER_OUTSIDE_KEYS);
  const markets = new Map<string | null, { id: string | null; name: string | null; income: number; expense: number }>();
  const trend = new Map(months.map((key) => [key, { income: 0, expense: 0 }]));

  for (const row of rows) {
    const key = reportingMonthKey(row.date);
    const point = trend.get(key);
    if (!point) continue;
    const paisa = toPaisa(row.amount);
    const earned = isIncome(row.type, row.billType);
    const spent = !earned && isExpenseType(row.type);
    if (earned) point.income += paisa;
    else if (spent) point.expense += paisa;
    if (key !== month) continue;

    if (earned) income[isServiceTaxPayment(row.type, row.billType) ? "serviceCharge" : INCOME_GROUP[row.type]] += paisa;
    else if (spent) expense[EXPENSE_GROUP[row.type]] += paisa;
    else if (OUTSIDE_GROUP[row.type]) outside[OUTSIDE_GROUP[row.type]] += paisa;

    if (!earned && !spent) continue;
    const market = markets.get(row.propertyId) ?? { id: row.propertyId, name: row.propertyName, income: 0, expense: 0 };
    if (earned) market.income += paisa;
    else market.expense += paisa;
    markets.set(row.propertyId, market);
  }

  const incomeTotal = total(income);
  const expenseTotal = total(expense);
  return {
    month,
    income: inTaka(income),
    expense: inTaka(expense),
    outside: inTaka(outside),
    incomeTotal: incomeTotal / 100,
    expenseTotal: expenseTotal / 100,
    profit: (incomeTotal - expenseTotal) / 100,
    // Markets with the biggest profit first; money booked to no property (office) comes last.
    markets: [...markets.values()]
      .map((m): OwnerMarketRow => ({ id: m.id, name: m.name, income: m.income / 100, expense: m.expense / 100, profit: (m.income - m.expense) / 100 }))
      .sort((a, b) => Number(a.id == null) - Number(b.id == null) || b.profit - a.profit),
    trend: months.map((key) => {
      const point = trend.get(key)!;
      return { month: key, income: point.income / 100, expense: point.expense / 100, profit: (point.income - point.expense) / 100 };
    }),
  };
}

export type LandlordRentMonth = {
  propertyName: string;
  // The agreement's fixed rent, or null when the owner is paid shop by shop.
  fixedRent: number | null;
  shopRents: number[];
  // What was recorded as paid for this month, whenever it was paid.
  paidForMonth: number;
};

// Costs of a month that are not paid yet: what is still owed to the landlords and staff, and
// company bills of the month. Shown beside the report only; a payment counts as a cost in the
// month it is made, so nothing here is taken off this month's net.
export function unpaidMonthCosts(landlords: LandlordRentMonth[], salaryLeft: number, billsLeft: number) {
  const landlordRent = landlords
    .map((landlord) => {
      const due = toPaisa(landlord.fixedRent ?? landlord.shopRents.reduce((sum, rent) => sum + rent, 0));
      return { propertyName: landlord.propertyName, amount: Math.max(0, due - toPaisa(landlord.paidForMonth)) / 100 };
    })
    .filter((line) => line.amount > 0)
    .sort((a, b) => a.propertyName.localeCompare(b.propertyName, "bn"));
  const salary = Math.max(0, toPaisa(salaryLeft)) / 100;
  const bills = Math.max(0, toPaisa(billsLeft)) / 100;
  const total = (landlordRent.reduce((sum, line) => sum + toPaisa(line.amount), 0) + toPaisa(salary) + toPaisa(bills)) / 100;
  return { landlordRent, salary, bills, total };
}
