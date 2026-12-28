import { isPaymentMonth } from "@/lib/payment-month";
import { sharedPaidThrough } from "@/lib/rent-paid-through";
import type { RentReceipt } from "@/lib/rent-cash";

// One tenant holding several shops in the same market: shown as one row, collected in one go,
// printed on one receipt. Money is still recorded shop by shop.

export const joinUnits = (labels: Iterable<string>) => [...new Set(labels)].join(", ");

type RentRow = {
  id: string;
  tenantId: string;
  propertyId: string;
  unitLabel: string;
  contactInfo: string | null;
  rentStatus: string;
  rentPastDue: boolean;
  selectedDueAmount: number;
  selectedPaidAmount: number;
  overdueAmount: number;
  pastDueAmount: number;
  pastDueMonthsCount: number;
  olderDueAmount?: number;
  currentDueDate: Date | null;
  lastPrintedAt: Date | null;
  lastReceivedAt: Date | null;
  readyAt: Date | null;
  printRevision: number;
  received?: RentReceipt[];
  paidThrough?: string | null;
};

const latest = (dates: (Date | null)[]) =>
  dates.reduce<Date | null>((best, date) => (date && (!best || date > best) ? date : best), null);

// `shops` holds the original rows when a row stands for several shops, otherwise null.
export type GroupedRentRow<T> = T & { shops: T[] | null };

export function groupRentRows<T extends RentRow>(rows: T[]): GroupedRentRow<T>[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = `${row.tenantId}|${row.propertyId}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()].map((shops) => {
    const [first] = shops;
    if (shops.length === 1) return { ...first, shops: null };
    const sum = (pick: (row: T) => number) => Math.round(shops.reduce((total, row) => total + pick(row) * 100, 0)) / 100;
    const overdueAmount = sum((row) => row.overdueAmount);
    const selectedPaidAmount = sum((row) => row.selectedPaidAmount);
    return {
      ...first,
      unitLabel: joinUnits(shops.map((row) => row.unitLabel)),
      contactInfo: shops.find((row) => row.contactInfo)?.contactInfo ?? null,
      rentStatus: overdueAmount === 0 ? "PAID" : selectedPaidAmount > 0 ? "PARTIAL" : "UNPAID",
      rentPastDue: shops.some((row) => row.rentPastDue),
      selectedDueAmount: sum((row) => row.selectedDueAmount),
      selectedPaidAmount,
      overdueAmount,
      pastDueAmount: sum((row) => row.pastDueAmount),
      olderDueAmount: sum((row) => row.olderDueAmount ?? 0),
      pastDueMonthsCount: Math.max(...shops.map((row) => row.pastDueMonthsCount)),
      currentDueDate: shops.reduce<Date | null>((best, row) => (row.currentDueDate && (!best || row.currentDueDate < best) ? row.currentDueDate : best), null),
      lastPrintedAt: latest(shops.map((row) => row.lastPrintedAt)),
      lastReceivedAt: latest(shops.map((row) => row.lastReceivedAt)),
      // The shared bill counts as ready, or printed, only when every unit's part is.
      readyAt: shops.every((row) => row.readyAt) ? latest(shops.map((row) => row.readyAt)) : null,
      printRevision: Math.min(...shops.map((row) => row.printRevision)),
      received: shops.flatMap((row) => row.received ?? []),
      paidThrough: sharedPaidThrough(shops.map((row) => row.paidThrough)),
      shops,
    } as GroupedRentRow<T>;
  });
}

// What starts ticked when money is collected: the same things the monthly bill asks for. That is the
// bill's month (and later months up to the one picked), plus the older dues put on that bill.
// Older dues left off the bill stay unticked. If nothing at all would be ticked, everything is.
export function dueTicks<T extends { leaseId: string; month: string; billId?: string }>(
  lines: T[], billMonth: string, currentMonth: string, onBill: Map<string, Set<string>>,
) {
  const first = billMonth < currentMonth ? billMonth : currentMonth;
  const ticks = lines.map((line) =>
    (line.month >= first && line.month <= billMonth) || Boolean(onBill.get(line.leaseId)?.has(line.billId ?? line.month)));
  return ticks.some(Boolean) ? ticks : lines.map(() => true);
}

// Rent of a unit and month, or (with billId) one utility bill of that unit.
export type CombinedSelection = { leaseId: string; month: string; billId?: string; amountCents: number; remainingCents: number };

// The form posts [{leaseId, month, billId?, amount: "9600", remainingCents}]. Anything odd rejects the whole payment.
export function readCombinedSelection(input: string | null): CombinedSelection[] | null {
  let rows: unknown;
  try {
    rows = JSON.parse(input ?? "null");
  } catch {
    return null;
  }
  if (!Array.isArray(rows) || !rows.length || rows.length > 200) return null;
  const seen = new Set<string>();
  const selection: CombinedSelection[] = [];
  for (const row of rows) {
    const { leaseId, month, billId, amount, remainingCents } = (row ?? {}) as Record<string, unknown>;
    if (billId !== undefined && (typeof billId !== "string" || !billId)) return null;
    if (typeof leaseId !== "string" || !leaseId || typeof month !== "string" || !isPaymentMonth(month) ||
        typeof amount !== "string" || !/^\d+(\.\d{1,2})?$/.test(amount) || !Number.isSafeInteger(remainingCents)) return null;
    const amountCents = Math.round(Number(amount) * 100);
    const key = billId ? `bill|${billId}` : `${leaseId}|${month}`;
    if (seen.has(key) || !Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > (remainingCents as number)) return null;
    seen.add(key);
    selection.push({ leaseId, month, ...(billId ? { billId: billId as string } : {}), amountCents, remainingCents: remainingCents as number });
  }
  return selection;
}

// Entries of one charge that differ only in how the money came, read as one amount.
export function mergeSplitEntries<T extends { rentPaymentId: string | null; utilityBillId: string | null; type: string; amount: number; date: Date }>(
  entries: T[], sameDay: (date: Date) => string,
): T[] {
  const merged = new Map<string, T>();
  entries.forEach((entry, index) => {
    const charge = entry.rentPaymentId ?? entry.utilityBillId;
    const key = charge ? `${charge}|${entry.type}|${sameDay(entry.date)}` : `entry|${index}`;
    const before = merged.get(key);
    merged.set(key, before ? { ...before, amount: Math.round((before.amount + entry.amount) * 100) / 100 } : entry);
  });
  return [...merged.values()];
}

// How much came each way, in the order it was entered; the same way with another number stays apart.
export function receivedByMethod(entries: { method: string | null; reference?: string | null; amount: number }[]) {
  const totals = new Map<string, { method: string; reference: string | null; amount: number }>();
  for (const { method, reference = null, amount } of entries) {
    if (!method) continue;
    const key = `${method}|${reference ?? ""}`;
    const before = totals.get(key)?.amount ?? 0;
    totals.set(key, { method, reference, amount: Math.round((before + amount) * 100) / 100 });
  }
  return [...totals.values()];
}

type ReceiptLine = { label: string; month: string; unit: string; amount: number; earlier: number; chargeTotal: number; date: Date };

// A several-shops receipt shows one line per charge and month, listing only the shop numbers.
export function groupReceiptLines<T extends ReceiptLine>(lines: T[], sameDay: (date: Date) => string) {
  const groups = new Map<string, T[]>();
  for (const line of lines) {
    const key = `${line.label}|${line.month}|${sameDay(line.date)}`;
    groups.set(key, [...(groups.get(key) ?? []), line]);
  }
  return [...groups.values()].map((group) => {
    const sum = (pick: (line: T) => number) => Math.round(group.reduce((total, line) => total + pick(line) * 100, 0)) / 100;
    return {
      ...group[0],
      amount: sum((line) => line.amount),
      earlier: sum((line) => line.earlier),
      chargeTotal: sum((line) => line.chargeTotal),
      units: [...new Set(group.map((line) => line.unit))],
    };
  });
}
