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

export type RentReceiptLine = RentReceipt & { leaseId: string; tenantName: string; unitLabel: string; propertyName: string };

type ShopInfo = { leaseId: string; tenantName: string; unitLabel: string; propertyId: string; propertyName: string };

// Bill money (electricity, water, service charge…) from one shop. `billType` is the bill's kind.
export type BillReceiptLine = ShopInfo & { billType: string | null; amount: number; paidOn: Date };

export type ShopReceipt = ShopInfo & {
  // Days the money came, in order (one entry per day).
  days: Date[];
  // This month's own rent.
  current: number;
  // Older rent that was owing, and which months.
  earlier: number;
  earlierMonths: string[];
  // Rent paid ahead, and for which months.
  advance: number;
  advanceMonths: string[];
  // Bill money, and which kinds of bill, in a fixed order.
  bills: number;
  billTypes: string[];
  // Rent and bills together.
  total: number;
};

const BILL_ORDER = ["ELECTRICITY", "WATER", "GAS", "SERVICE_TAX", "SECURITY", "WASTE", "OTHER"];

// One row per shop for the reports: how much of what came in this month was this month's rent,
// older dues, paid ahead, or bill money, so a reader sees it at a glance. A shop that paid only
// bills (rent already paid ahead) still gets its row.
export function receiptsByShop(
  rows: (RentReceiptLine & { propertyId: string })[],
  month: string,
  dayKey: (date: Date) => string,
  billRows: BillReceiptLine[] = [],
): ShopReceipt[] {
  type Rent = RentReceiptLine & { propertyId: string };
  const shops = new Map<string, { first: ShopInfo; rent: Rent[]; bills: BillReceiptLine[] }>();
  const shopOf = (row: ShopInfo) => {
    const shop = shops.get(row.leaseId) ?? { first: row, rent: [], bills: [] };
    shops.set(row.leaseId, shop);
    return shop;
  };
  for (const row of rows) shopOf(row).rent.push(row);
  for (const row of billRows) shopOf(row).bills.push(row);
  const sum = (list: { amount: number }[]) => cents(list) / 100;
  const monthsOf = (list: Rent[]) => [...new Set(list.map((row) => row.forMonth))].sort();
  return [...shops.values()]
    .map(({ first, rent, bills }) => {
      const earlier = rent.filter((row) => row.forMonth < month);
      const advance = rent.filter((row) => row.forMonth > month);
      const days = new Map<string, Date>();
      for (const row of [...rent, ...bills].sort((a, b) => a.paidOn.getTime() - b.paidOn.getTime())) {
        if (!days.has(dayKey(row.paidOn))) days.set(dayKey(row.paidOn), row.paidOn);
      }
      const rank = (type: string) => (BILL_ORDER.indexOf(type) + 1 || BILL_ORDER.length + 1);
      return {
        leaseId: first.leaseId,
        tenantName: first.tenantName,
        unitLabel: first.unitLabel,
        propertyId: first.propertyId,
        propertyName: first.propertyName,
        days: [...days.values()].sort((a, b) => a.getTime() - b.getTime()),
        current: sum(rent.filter((row) => row.forMonth === month)),
        earlier: sum(earlier),
        earlierMonths: monthsOf(earlier),
        advance: sum(advance),
        advanceMonths: monthsOf(advance),
        bills: sum(bills),
        billTypes: [...new Set(bills.flatMap((row) => (row.billType ? [row.billType] : [])))].sort((a, b) => rank(a) - rank(b)),
        total: sum([...rent, ...bills]),
      };
    })
    .sort((a, b) =>
      a.propertyName.localeCompare(b.propertyName, "bn")
      || a.tenantName.localeCompare(b.tenantName, "bn")
      || a.unitLabel.localeCompare(b.unitLabel, "bn", { numeric: true }));
}
