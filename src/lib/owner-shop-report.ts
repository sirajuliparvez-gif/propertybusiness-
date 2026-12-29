import { isExpenseType, isIncome } from "@/lib/finance-types";
import { ownerExpenseKey, type OwnerExpenseKey } from "@/lib/owner-report";
import { reportingMonthKey } from "@/lib/reporting-period";
import { compareUnitLabels, sortByUnitLabel } from "@/lib/unit-label-key";

// One month, market by market and shop by shop: what each shop's rent was, how much of it is
// settled, what it still owes, and the money that actually came from it during the month.

export type OwnerUnit = {
  id: string;
  label: string;
  propertyId: string;
  propertyName: string;
  // Show it as empty when nobody held it that month (false for hotel rooms and closed units).
  canBeVacant: boolean;
  leases: { id: string; tenantName: string; left: boolean }[];
};

export type OwnerShopTransaction = {
  type: string;
  amount: number;
  date: Date;
  propertyId: string | null;
  // Names a market that has no shop in the app yet, so it is not taken for the office.
  propertyName?: string | null;
  unitId: string | null;
  leaseId: string | null;
  billType: string | null;
  // The expense's own kind, shown instead of the group it is counted in.
  category?: string | null;
  detail: string;
  // The month a salary, landlord rent or bill payment was for (it still counts in the month paid).
  forMonth?: string | null;
};

export type OwnerShop = {
  key: string;
  unit: string;
  tenant: string | null;
  // Has money or an old due this month but no rent of this month, e.g. someone who left.
  noRent: boolean;
  // The tenant has given up this shop by now (explains two names on one shop).
  left: boolean;
  due: number;
  settled: number;
  remaining: number;
  olderDue: number;
  billDue: number;
  received: number;
};

export type OwnerExpenseLine = { date: Date; key: OwnerExpenseKey; type: string; category: string | null; detail: string; amount: number; forMonth: string | null };

export type OwnerMarketDetail = {
  id: string | null;
  name: string | null;
  shops: OwnerShop[];
  totals: Pick<OwnerShop, "due" | "settled" | "remaining" | "olderDue" | "billDue" | "received">;
  // Income of the market that no shop row accounts for (hotel stays and the like).
  otherIncome: number;
  expenses: OwnerExpenseLine[];
  income: number;
  expense: number;
  profit: number;
};

const add = (...amounts: number[]) => amounts.reduce((sum, amount) => sum + Math.round(amount * 100), 0) / 100;

export function buildOwnerShopReport({ month, units, rentRows, olderDue, bills, transactions }: {
  month: string;
  units: OwnerUnit[];
  rentRows: { id: string; tenantName: string; propertyId?: string; propertyName: string; unitLabel: string; due: number; settled: number; remaining: number }[];
  // Rent of earlier months still unpaid, by lease.
  olderDue: Map<string, number>;
  // This month's bills the tenant has to pay, with what is still unpaid.
  bills: { leaseId: string | null; unitId: string | null; remaining: number }[];
  transactions: OwnerShopTransaction[];
}): OwnerMarketDetail[] {
  const markets = new Map<string | null, { id: string | null; name: string | null; shops: Map<string, OwnerShop>; otherIncome: number; expenses: OwnerExpenseLine[] }>();
  const market = (id: string | null, name: string | null) => {
    let found = markets.get(id);
    if (!found) markets.set(id, found = { id, name, shops: new Map(), otherIncome: 0, expenses: [] });
    return found;
  };
  const leases = new Map(units.flatMap((unit) => unit.leases.map((lease) => [lease.id, { unit, tenant: lease.tenantName, left: lease.left }])));
  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  const empty = { due: 0, settled: 0, remaining: 0, olderDue: 0, billDue: 0, received: 0 };

  for (const row of rentRows) {
    market(row.propertyId ?? null, row.propertyName).shops.set(row.id, {
      ...empty, key: row.id, unit: row.unitLabel, tenant: row.tenantName, noRent: false, left: leases.get(row.id)?.left ?? false,
      due: row.due, settled: row.settled, remaining: row.remaining,
    });
  }

  // The row of a lease, made on first use for a lease with no rent this month.
  const shopOfLease = (leaseId: string) => {
    const lease = leases.get(leaseId);
    if (!lease) return null;
    const home = market(lease.unit.propertyId, lease.unit.propertyName);
    let shop = home.shops.get(leaseId);
    if (!shop) home.shops.set(leaseId, shop = { ...empty, key: leaseId, unit: lease.unit.label, tenant: lease.tenant, noRent: true, left: lease.left });
    return shop;
  };
  // Money or a bill recorded against the unit only belongs to whoever holds it this month.
  const shopOfUnit = (unitId: string) => {
    const unit = unitById.get(unitId);
    if (!unit) return null;
    const home = markets.get(unit.propertyId);
    return unit.leases.map((lease) => home?.shops.get(lease.id)).find((shop) => shop && !shop.noRent) ?? null;
  };

  for (const [leaseId, amount] of olderDue) {
    if (amount <= 0) continue;
    const shop = shopOfLease(leaseId);
    if (shop) shop.olderDue = add(shop.olderDue, amount);
  }

  for (const entry of transactions) {
    if (reportingMonthKey(entry.date) !== month) continue;
    const earned = isIncome(entry.type, entry.billType);
    if (!earned && !isExpenseType(entry.type)) continue;
    const unit = entry.unitId ? unitById.get(entry.unitId) : undefined;
    const name = markets.get(entry.propertyId)?.name ?? units.find((u) => u.propertyId === entry.propertyId)?.propertyName ?? unit?.propertyName ?? entry.propertyName ?? null;
    const home = market(entry.propertyId, name);
    if (!earned) {
      home.expenses.push({ date: entry.date, key: ownerExpenseKey(entry.type), type: entry.type, category: entry.category ?? null, detail: entry.detail, amount: entry.amount, forMonth: entry.forMonth ?? null });
      continue;
    }
    const shop = (entry.leaseId ? shopOfLease(entry.leaseId) : null) ?? (entry.unitId ? shopOfUnit(entry.unitId) : null);
    // Money counted under one market must also show under it, even if the lease sits elsewhere.
    if (shop && home.shops.has(shop.key)) shop.received = add(shop.received, entry.amount);
    else home.otherIncome = add(home.otherIncome, entry.amount);
  }

  for (const bill of bills) {
    if (bill.remaining <= 0) continue;
    const shop = (bill.leaseId ? shopOfLease(bill.leaseId) : null) ?? (bill.unitId ? shopOfUnit(bill.unitId) : null);
    if (shop) shop.billDue = add(shop.billDue, bill.remaining);
  }

  for (const unit of units) {
    if (!unit.canBeVacant) continue;
    const home = market(unit.propertyId, unit.propertyName);
    if (unit.leases.some((lease) => home.shops.get(lease.id)?.noRent === false)) continue;
    home.shops.set(`vacant:${unit.id}`, { ...empty, key: `vacant:${unit.id}`, unit: unit.label, tenant: null, noRent: true, left: false });
  }

  return [...markets.values()]
    .map((m): OwnerMarketDetail => {
      const shops = sortByUnitLabel([...m.shops.values()], (shop) => shop.unit);
      const sum = (field: keyof typeof empty) => add(...shops.map((shop) => shop[field]));
      const totals = { due: sum("due"), settled: sum("settled"), remaining: sum("remaining"), olderDue: sum("olderDue"), billDue: sum("billDue"), received: sum("received") };
      const income = add(totals.received, m.otherIncome);
      const expense = add(...m.expenses.map((line) => line.amount));
      return {
        id: m.id, name: m.name, shops, totals, otherIncome: m.otherIncome,
        expenses: m.expenses.sort((a, b) => a.date.getTime() - b.date.getTime()),
        income, expense, profit: add(income, -expense),
      };
    })
    // Same order as the market summary: by name, money of no property (office) last.
    .sort((a, b) => Number(a.id == null) - Number(b.id == null) || compareUnitLabels(a.name ?? "", b.name ?? ""));
}
