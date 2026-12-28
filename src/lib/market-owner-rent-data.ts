import { dhakaISO, dhakaMonthKey, dhakaNow } from "@/lib/dhaka-time";
import { ownerRentMonths, type OwnerAgreement, type OwnerRentRow } from "@/lib/market-owner-rent";
import { isPaymentMonth, paymentMonthRange } from "@/lib/payment-month";
import { prisma } from "@/lib/prisma";
import { LEDGER_START_MONTH } from "@/lib/rent-ledger";
import type { Prisma } from "@/generated/prisma/client";

const marketSelect = {
  id: true,
  name: true,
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

// Rent still to be paid to market owners for the current month, all running markets together.
export async function getOwnerRentLeftThisMonth() {
  const currentMonth = dhakaMonthKey(dhakaNow());
  const markets = await prisma.property.findMany({ where: { status: "ACTIVE", deletedAt: null }, select: marketSelect });
  return markets.reduce((sum, market) => sum + (monthsOf(market, currentMonth).find((m) => m.month === currentMonth)?.left ?? 0), 0);
}

export async function getMarketOwnerRent(requestedMonth?: string) {
  const currentMonth = dhakaMonthKey(dhakaNow());
  const month = isPaymentMonth(requestedMonth) && requestedMonth >= LEDGER_START_MONTH && requestedMonth <= currentMonth
    ? requestedMonth
    : currentMonth;
  const [markets, paidEntries] = await Promise.all([
    prisma.property.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: marketSelect }),
    // The payments behind the month's "paid", whatever day they were made on.
    prisma.transaction.findMany({
      where: { type: "RENT_PAID_TO_OWNER", ownerRentPayment: { month } },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      select: { id: true, amount: true, date: true, method: true, propertyId: true, unit: { select: { label: true } } },
    }),
  ]);

  const rows = markets.map((market) => {
    const months = monthsOf(market, currentMonth);
    const now = months.find((m) => m.month === month) ?? null;
    const older = months.filter((m) => m.month < month && m.left > 0);
    return {
      propertyId: market.id,
      marketName: market.name,
      // Often the owner was entered under the market's own name; saying it twice helps nobody.
      ownerName: market.owner.name.trim() === market.name.trim() ? null : market.owner.name,
      due: now?.due ?? 0,
      paid: now?.paid ?? 0,
      left: now?.left ?? 0,
      olderLeft: older.reduce((sum, m) => sum + m.left, 0),
      olderCount: older.length,
      oldestMonth: older[0]?.month ?? null,
      payments: paidEntries.filter((entry) => entry.propertyId === market.id).map((entry) => ({
        id: entry.id, amount: Number(entry.amount), date: entry.date, method: entry.method, unitLabel: entry.unit?.label ?? null,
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
