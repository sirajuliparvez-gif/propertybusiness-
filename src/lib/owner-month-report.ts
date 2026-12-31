import { isExpenseType, isIncome } from "@/lib/finance-types";
import { compareUnitLabels, sortByUnitLabel } from "@/lib/unit-label-key";

// The owner's month in plain sums. Rent counts when the money comes in; the market owners' rent
// and the salaries count in full for the month, paid or not, so a month whose rent to the market
// owner is still unpaid does not look like a profit.

const cents = (amounts: number[]) => amounts.reduce((sum, amount) => sum + Math.round(amount * 100), 0) / 100;
const sumOf = <T,>(rows: T[], amount: (row: T) => number) => cents(rows.map(amount));

export type ReportEntry = { type: string; billType: string | null; propertyId: string | null; amount: number };
type MarketAmount = { propertyId: string | null; amount: number };
type MarketDue = { propertyId: string | null; due: number; paid: number };

// A tenant's rent can be split in rent and service charge when it is taken; both are the rent.
const isRent = (type: string) => type === "RENT_RECEIVED_FROM_TENANT" || type === "SERVICE_CHARGE_RECEIVED_FROM_TENANT";
// Counted from what is due for the month instead.
const isDueCost = (type: string) => type === "RENT_PAID_TO_OWNER" || type === "PAYROLL_EXPENSE";

export function ownerMonthResult({ entries, landlords, salaries, markets }: {
  entries: ReportEntry[];
  landlords: MarketDue[];
  salaries: MarketDue[];
  markets: { id: string; name: string }[];
}) {
  const income = entries.filter((entry) => isIncome(entry.type, entry.billType));
  const lines = {
    rent: income.filter((entry) => isRent(entry.type)) as MarketAmount[],
    otherIncome: income.filter((entry) => !isRent(entry.type)) as MarketAmount[],
    landlords: landlords.map((row) => ({ propertyId: row.propertyId, amount: Math.max(row.due, row.paid) })),
    salary: salaries.map((row) => ({ propertyId: row.propertyId, amount: Math.max(row.due, row.paid) })),
    otherCost: entries.filter((entry) => !isIncome(entry.type, entry.billType) && isExpenseType(entry.type) && !isDueCost(entry.type)) as MarketAmount[],
  };
  const resultOf = (rows: (list: MarketAmount[]) => MarketAmount[]) => {
    const sum = (list: MarketAmount[]) => sumOf(rows(list), (row) => row.amount);
    return cents([sum(lines.rent), sum(lines.otherIncome), -sum(lines.landlords), -sum(lines.salary), -sum(lines.otherCost)]);
  };
  const total = (list: MarketAmount[]) => sumOf(list, (row) => row.amount);
  const names = new Map(markets.map((market) => [market.id, market.name]));
  const active = new Set(Object.values(lines).flat().filter((row) => row.amount !== 0).map((row) => row.propertyId));
  return {
    rent: total(lines.rent), otherIncome: total(lines.otherIncome),
    landlords: total(lines.landlords), salary: total(lines.salary), otherCost: total(lines.otherCost),
    profit: resultOf((list) => list),
    // By name; what belongs to no market (the office) comes last.
    markets: [...active]
      .map((id) => ({ id, name: id ? names.get(id) ?? null : null, profit: resultOf((list) => list.filter((row) => row.propertyId === id)) }))
      .sort((a, b) => Number(a.name === null) - Number(b.name === null) || compareUnitLabels(a.name ?? "", b.name ?? "")),
  };
}

export const CASH_IN_KINDS = ["rent", "hotel", "deposit", "tenantBills", "landlordDepositBack", "hotelDeposit", "rest"] as const;
export const CASH_OUT_KINDS = ["depositBack", "ownerTook", "landlords", "salary", "tenantBillsPaid", "otherCost", "landlordDeposit", "hotelDepositBack", "rest"] as const;
type CashInKind = (typeof CASH_IN_KINDS)[number];
type CashOutKind = (typeof CASH_OUT_KINDS)[number];

const CASH_IN: Record<string, CashInKind> = {
  RENT_RECEIVED_FROM_TENANT: "rent", SERVICE_CHARGE_RECEIVED_FROM_TENANT: "rent",
  GUEST_STAY_PAYMENT_RECEIVED: "hotel",
  DOWNPAYMENT_RECEIVED_FROM_TENANT: "deposit",
  UTILITY_REIMBURSEMENT_FROM_TENANT: "tenantBills", UTILITY_PROFIT_FROM_TENANT: "tenantBills",
  DOWNPAYMENT_REFUND_FROM_OWNER: "landlordDepositBack",
  GUEST_DEPOSIT_RECEIVED: "hotelDeposit",
};
const CASH_OUT: Record<string, CashOutKind> = {
  DOWNPAYMENT_REFUND_TO_TENANT: "depositBack",
  OWNER_WITHDRAWAL: "ownerTook",
  RENT_PAID_TO_OWNER: "landlords",
  PAYROLL_EXPENSE: "salary",
  UTILITY_BILL_PAID: "tenantBillsPaid",
  UTILITY_EXPENSE: "otherCost", MAINTENANCE_EXPENSE: "otherCost", OTHER: "otherCost",
  DOWNPAYMENT_PAID_TO_OWNER: "landlordDeposit",
  GUEST_DEPOSIT_REFUND: "hotelDepositBack",
};

// All money of the month, as the cash report counts it: earned or not. A type not named above is
// shown under "rest", never dropped.
export function ownerMonthCash(entries: { type: string; incoming: boolean; amount: number }[]) {
  const side = <K extends string>(kinds: readonly K[], list: typeof entries, kindOf: Record<string, K>, rest: K) => {
    const rows = kinds
      .map((kind) => ({ kind, amount: sumOf(list.filter((entry) => (kindOf[entry.type] ?? rest) === kind), (entry) => entry.amount) }))
      .filter((row) => row.amount !== 0);
    return { rows, total: sumOf(list, (entry) => entry.amount) };
  };
  const cameIn = side(CASH_IN_KINDS, entries.filter((entry) => entry.incoming), CASH_IN, "rest");
  const wentOut = side(CASH_OUT_KINDS, entries.filter((entry) => !entry.incoming), CASH_OUT, "rest");
  return { cameIn, wentOut, change: cents([cameIn.total, -wentOut.total]) };
}

// Whole taka for the first page. The parts are rounded so that they still add up to the rounded
// total: the ones nearest the next taka give way first.
export function roundToTotal(parts: number[]) {
  const total = Math.round(cents(parts));
  const rounded = parts.map((part) => Math.round(part));
  let off = total - rounded.reduce((sum, part) => sum + part, 0);
  const step = Math.sign(off);
  const order = parts.map((part, index) => ({ index, room: (part - rounded[index]) * step })).sort((a, b) => b.room - a.room);
  for (const { index } of order) {
    if (off === 0) break;
    rounded[index] += step;
    off -= step;
  }
  return rounded;
}

export type RentOfMonth = {
  leaseId: string; unit: string; tenant: string; left: boolean;
  propertyId: string; propertyName: string;
  month: string; amount: number;
};
export type MonthAmount = { month: string; amount: number };
export type RentGridRow = { leaseId: string; unit: string; tenant: string; left: boolean; months: MonthAmount[]; total: number };
export type RentGridMarket = { id: string; name: string; rows: RentGridRow[]; total: number };

// One line per shop with an amount for each month, market by market.
export function rentGrid(entries: RentOfMonth[], order: "shop" | "biggest"): RentGridMarket[] {
  return [...Map.groupBy(entries.filter((entry) => entry.amount !== 0), (entry) => entry.propertyId)].map(([id, list]) => {
    const rows = sortByUnitLabel([...Map.groupBy(list, (entry) => entry.leaseId).values()].map((mine): RentGridRow => ({
      leaseId: mine[0].leaseId, unit: mine[0].unit, tenant: mine[0].tenant, left: mine[0].left,
      months: [...Map.groupBy(mine, (entry) => entry.month)]
        .map(([month, same]) => ({ month, amount: sumOf(same, (entry) => entry.amount) }))
        .sort((a, b) => a.month.localeCompare(b.month)),
      total: sumOf(mine, (entry) => entry.amount),
    })), (row) => row.unit);
    if (order === "biggest") rows.sort((a, b) => b.total - a.total);
    return { id, name: list[0].propertyName, rows, total: sumOf(rows, (row) => row.total) };
  }).sort((a, b) => compareUnitLabels(a.name, b.name));
}

const monthIndex = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
const monthKey = (index: number) => `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;

export type RentColumn = { key: "earlier" | "later" | "month"; month: string | null };

// A column for the report's month and the two before it. Older months share one column in front,
// months paid ahead one behind, and both only where there is something in them.
export function rentColumns(rows: RentGridRow[], month: string, firstMonth: string): RentColumn[] {
  const used = new Set(rows.flatMap((row) => row.months.map((entry) => entry.month)));
  const last = monthIndex(month);
  const own = [last - 2, last - 1, last].map(monthKey);
  const later = [...used].filter((key) => key > month);
  return [
    ...([...used].some((key) => key < own[0]) ? [{ key: "earlier" as const, month: null }] : []),
    ...own.filter((key) => key >= firstMonth || used.has(key)).map((key) => ({ key: "month" as const, month: key })),
    // A single month ahead is simply named.
    ...(later.length ? [{ key: "later" as const, month: later.length === 1 ? later[0] : null }] : []),
  ];
}

export function columnAmounts(row: RentGridRow, column: RentColumn, month: string): MonthAmount[] {
  if (column.month) return row.months.filter((entry) => entry.month === column.month);
  if (column.key === "later") return row.months.filter((entry) => entry.month > month);
  const from = monthKey(monthIndex(month) - 2);
  return row.months.filter((entry) => entry.month < from);
}

// Months in a row with the same rent are named together ("April to September").
export function joinEqualMonths(months: MonthAmount[]) {
  const groups: { from: string; to: string; each: number; amount: number }[] = [];
  for (const { month, amount } of months) {
    const last = groups[groups.length - 1];
    if (last && last.each === amount && monthIndex(month) === monthIndex(last.to) + 1) {
      last.to = month;
      last.amount = cents([last.amount, amount]);
    } else groups.push({ from: month, to: month, each: amount, amount });
  }
  return groups;
}
