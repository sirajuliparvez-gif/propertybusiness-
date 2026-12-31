import { dhakaISO, dhakaMonthKey, dhakaNow } from "@/lib/dhaka-time";
import { ownerRentMonthFor, ownerRentMonths, ownerRentSteps, timesPaid, type OwnerAgreement, type OwnerRentRow } from "@/lib/market-owner-rent";
import { isPaymentMonth, paymentMonthRange } from "@/lib/payment-month";
import { prisma } from "@/lib/prisma";
import { LEDGER_START_MONTH } from "@/lib/rent-ledger";
import { compareUnitLabels } from "@/lib/unit-label-key";
import type { Prisma } from "@/generated/prisma/client";

const marketSelect = {
  id: true,
  name: true,
  ownerRentMonthsBehind: true,
  owner: { select: { name: true } },
  unitTypes: { select: { ownerRentAmount: true, units: { select: { ownerRentAmount: true } } } },
  ownerLeaseAgreements: {
    select: {
      id: true, startDate: true, endDate: true, status: true, fixedMonthlyRentAmount: true,
      ownerRentPayments: { select: { month: true, unitId: true, dueAmount: true, paidAmount: true } },
    },
  },
} satisfies Prisma.PropertySelect;

type MarketRow = Prisma.PropertyGetPayload<{ select: typeof marketSelect }>;

function monthsOf(market: MarketRow, currentMonth: string) {
  const agreements: OwnerAgreement[] = market.ownerLeaseAgreements.map((a) => ({
    id: a.id,
    startMonth: dhakaISO(a.startDate).slice(0, 7),
    endMonth: a.endDate ? dhakaISO(a.endDate).slice(0, 7) : null,
    active: a.status === "ACTIVE",
    fixedRent: a.fixedMonthlyRentAmount == null ? null : Number(a.fixedMonthlyRentAmount),
  }));
  const rows: OwnerRentRow[] = market.ownerLeaseAgreements.flatMap((a) => a.ownerRentPayments.map((p) => ({
    agreementId: a.id, month: p.month, unitId: p.unitId, dueAmount: Number(p.dueAmount), paidAmount: Number(p.paidAmount),
  })));
  const shopRent = market.unitTypes.reduce((sum, type) =>
    sum + type.units.reduce((s, unit) => s + Number(unit.ownerRentAmount ?? type.ownerRentAmount ?? 0), 0), 0);
  return ownerRentMonths({ agreements, shopRent, rows, currentMonth });
}

// The months one market still owes its owner, for the form that pays them. `db` lets the saving
// action read inside its own transaction.
export async function getMarketOwnerMonths(propertyId: string, db: Pick<Prisma.TransactionClient, "property"> = prisma) {
  const market = await db.property.findFirst({ where: { id: propertyId, deletedAt: null }, select: marketSelect });
  return market ? monthsOf(market, dhakaMonthKey(dhakaNow())) : [];
}

// What is still to be paid to each market's owner in one month: that month's rent, or the month
// before's where the owner is paid a month behind.
export async function getOwnerRentLeft(month: string) {
  const currentMonth = dhakaMonthKey(dhakaNow());
  const markets = await prisma.property.findMany({
    where: { deletedAt: null }, select: marketSelect,
  });
  return markets.flatMap((market) => {
    const rentMonth = ownerRentMonthFor(month, market.ownerRentMonthsBehind);
    const left = monthsOf(market, currentMonth).find((m) => m.month === rentMonth)?.left ?? 0;
    return left > 0 ? [{ propertyName: market.name, rentMonth, left }] : [];
  }).sort((a, b) => compareUnitLabels(a.propertyName, b.propertyName));
}

// The same, with what is left of the months before it.
export async function getOwnerRentLeftWithEarlier(month: string) {
  const currentMonth = dhakaMonthKey(dhakaNow());
  const markets = await prisma.property.findMany({ where: { deletedAt: null }, select: marketSelect });
  return markets.map((market) => {
    const rentMonth = ownerRentMonthFor(month, market.ownerRentMonthsBehind);
    const months = monthsOf(market, currentMonth);
    return {
      propertyId: market.id, propertyName: market.name,
      left: months.find((m) => m.month === rentMonth)?.left ?? 0,
      earlier: months.reduce((sum, m) => sum + (m.month < rentMonth ? m.left : 0), 0),
    };
  }).filter((market) => market.left > 0 || market.earlier > 0);
}

// The dashboard's figure: everything the running markets still owe their owners up to this month,
// older months too, like the rent and salary it is set against.
export async function getOwnerRentOwedToDate() {
  const currentMonth = dhakaMonthKey(dhakaNow());
  const markets = await prisma.property.findMany({ where: { deletedAt: null, status: "ACTIVE" }, select: marketSelect });
  return markets.reduce((total, market) => {
    const lastMonth = ownerRentMonthFor(currentMonth, market.ownerRentMonthsBehind);
    return total + monthsOf(market, currentMonth).reduce((sum, m) => sum + (m.month <= lastMonth ? m.left : 0), 0);
  }, 0);
}

export async function getMarketOwnerRent(requestedMonth?: string) {
  const currentMonth = dhakaMonthKey(dhakaNow());
  const month = isPaymentMonth(requestedMonth) && requestedMonth >= LEDGER_START_MONTH && requestedMonth <= currentMonth
    ? requestedMonth
    : currentMonth;
  const [markets, paidEntries] = await Promise.all([
    prisma.property.findMany({ where: { deletedAt: null }, select: marketSelect }),
    // The payments behind the month's "paid", whatever day they were made on.
    prisma.transaction.findMany({
      where: { type: "RENT_PAID_TO_OWNER", ownerRentPayment: { month: { in: [month, ownerRentMonthFor(month, 1)] } } },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true, amount: true, date: true, method: true, notes: true, paymentReceiptId: true, propertyId: true, unit: { select: { label: true } },
        ownerRentPayment: { select: { month: true } },
      },
    }),
  ]);

  const rows = markets.sort((a, b) => compareUnitLabels(a.name, b.name)).map((market) => {
    const months = monthsOf(market, currentMonth);
    const rentMonth = ownerRentMonthFor(month, market.ownerRentMonthsBehind);
    const now = months.find((m) => m.month === rentMonth) ?? null;
    const older = months.filter((m) => m.month < rentMonth && m.left > 0);
    return {
      propertyId: market.id,
      marketName: market.name,
      monthsBehind: market.ownerRentMonthsBehind,
      // The month whose rent this row is about.
      rentMonth,
      // Often the owner was entered under the market's own name; saying it twice helps nobody.
      ownerName: market.owner.name.trim() === market.name.trim() ? null : market.owner.name,
      due: now?.due ?? 0,
      paid: now?.paid ?? 0,
      left: now?.left ?? 0,
      olderLeft: older.reduce((sum, m) => sum + m.left, 0),
      olderCount: older.length,
      oldestMonth: older[0]?.month ?? null,
      payments: paidEntries.filter((entry) => entry.propertyId === market.id && entry.ownerRentPayment?.month === rentMonth).map((entry) => ({
        id: entry.id, amount: Number(entry.amount), date: entry.date, method: entry.method, unitLabel: entry.unit?.label ?? null,
        notes: entry.notes, time: entry.paymentReceiptId ?? entry.id,
      })),
      owedMonths: months.filter((m) => m.left > 0).map(({ month: key, left }) => ({ month: key, left })),
    };
  });
  const total = (key: "due" | "paid" | "left" | "olderLeft") => rows.reduce((sum, row) => sum + row[key], 0);
  return {
    month,
    monthOptions: currentMonth >= LEDGER_START_MONTH ? paymentMonthRange(LEDGER_START_MONTH, currentMonth, 600).reverse() : [currentMonth],
    rows,
    totals: { due: total("due"), paid: total("paid"), left: total("left"), olderLeft: total("olderLeft") },
  };
}

export type MarketOwnerRentRow = Awaited<ReturnType<typeof getMarketOwnerRent>>["rows"][number];

// Everything paid to one market's owner, month by month, newest month first.
export async function getMarketOwnerHistory(propertyId: string) {
  const currentMonth = dhakaMonthKey(dhakaNow());
  const [market, entries] = await Promise.all([
    prisma.property.findFirst({ where: { id: propertyId, deletedAt: null }, select: marketSelect }),
    prisma.transaction.findMany({
      where: { propertyId, type: "RENT_PAID_TO_OWNER" },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true, amount: true, date: true, method: true, notes: true, ownerRentPaymentId: true, paymentReceiptId: true,
        unit: { select: { label: true } }, recordedBy: { select: { name: true } }, ownerRentPayment: { select: { month: true } },
      },
    }),
  ]);
  if (!market) return null;
  const rentMonth = ownerRentMonthFor(currentMonth, market.ownerRentMonthsBehind);
  const months = monthsOf(market, currentMonth);
  const payments = entries.map((entry) => ({
    id: entry.id, amount: Number(entry.amount), date: entry.date, method: entry.method, notes: entry.notes,
    // What was handed over together, in more than one way, is one time of paying.
    time: entry.paymentReceiptId ?? entry.id,
    unitLabel: entry.unit?.label ?? null, by: entry.recordedBy?.name ?? null,
    month: entry.ownerRentPayment?.month ?? dhakaISO(entry.date).slice(0, 7), canReverse: Boolean(entry.ownerRentPaymentId),
  }));
  // Rent of a month before the accounts begin has no "left": only what was paid is known.
  const early = [...new Set(payments.map((p) => p.month))].filter((key) => !months.some((m) => m.month === key));
  const rows = [...months.map((m) => ({ ...m, tracked: true })), ...early.map((key) => {
    const paid = payments.filter((p) => p.month === key).reduce((sum, p) => sum + Math.round(p.amount * 100), 0) / 100;
    return { month: key, agreementId: "", due: paid, paid, left: 0, tracked: false };
  })]
    .sort((a, b) => b.month.localeCompare(a.month))
    .map((m) => ({ ...m, notDueYet: m.month > rentMonth, ...ownerRentSteps(m, payments.filter((p) => p.month === m.month)) }));
  const sum = (values: number[]) => values.reduce((total, value) => total + Math.round(value * 100), 0) / 100;
  return {
    propertyId: market.id,
    marketName: market.name,
    ownerName: market.owner.name.trim() === market.name.trim() ? null : market.owner.name,
    monthsBehind: market.ownerRentMonthsBehind,
    rentMonth,
    months: rows,
    paidTotal: sum(rows.map((m) => m.paid)),
    paidTimes: timesPaid(payments),
    lastPaid: payments.at(-1) ?? null,
    leftTotal: sum(rows.filter((m) => !m.notDueYet).map((m) => m.left)),
    owedMonths: months.filter((m) => m.left > 0).map(({ month, left }) => ({ month, left })),
  };
}

export type MarketOwnerHistory = NonNullable<Awaited<ReturnType<typeof getMarketOwnerHistory>>>;
