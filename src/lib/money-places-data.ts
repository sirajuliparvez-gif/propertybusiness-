import { dhakaISO } from "@/lib/dhaka-time";
import { balanceOf, countGap, isMoneyPlace, MONEY_PLACES, PLACE_METHODS, sinceCount, withBalance, type Flow, type MoneyPlace } from "@/lib/money-places";
import { prisma } from "@/lib/prisma";
import { OUR_BILL_SHARE } from "@/lib/utility-office";
import type { Prisma } from "@/generated/prisma/client";

type Db = Prisma.TransactionClient;

// Money in and out of one place since it was counted: the app's entries, and money moved between places.
export async function placeFlow(db: Db, place: MoneyPlace, count: { startsAt: Date; createdAt: Date }): Promise<Flow> {
  const since = sinceCount(count);
  const [entries, movedIn, movedOut] = await Promise.all([
    db.transaction.groupBy({
      by: ["direction"], orderBy: { direction: "asc" },
      where: { method: { in: [...PLACE_METHODS[place]] }, ...since }, _sum: { amount: true },
    }),
    db.moneyTransfer.aggregate({ where: { toPlace: place, ...since }, _sum: { amount: true } }),
    db.moneyTransfer.aggregate({ where: { fromPlace: place, ...since }, _sum: { amount: true } }),
  ]);
  const sum = (direction: "INCOMING" | "OUTGOING") => Number(entries.find((row) => row.direction === direction)?._sum?.amount ?? 0);
  return { incoming: sum("INCOMING") + Number(movedIn._sum.amount ?? 0), outgoing: sum("OUTGOING") + Number(movedOut._sum.amount ?? 0) };
}

export const latestCount = (db: Db, place: MoneyPlace) =>
  db.moneyCount.findFirst({ where: { place }, orderBy: { createdAt: "desc" } });

// Entries that say "other" or nothing about how the money moved belong to no place.
const unplacedWhere = (since: ReturnType<typeof sinceCount>) => ({
  OR: [{ method: null }, { method: "OTHER" as const }],
  NOT: OUR_BILL_SHARE,
  ...since,
});

export async function getMoneyPlaces() {
  const places = await Promise.all(MONEY_PLACES.map(async (place) => {
    const count = await latestCount(prisma, place);
    if (!count) return { place, count: null };
    const flow = await placeFlow(prisma, place, count);
    const counted = Number(count.countedAmount);
    return { place, count: { ...flow, counted, balance: balanceOf(counted, flow), startsAt: count.startsAt, createdAt: count.createdAt } };
  }));
  // From the first of the counts now in use.
  const first = places.flatMap(({ count }) => (count ? [count] : [])).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
  const since = first ? sinceCount(first) : null;
  const unplaced = since
    ? await prisma.transaction.groupBy({ by: ["direction"], orderBy: { direction: "asc" }, where: unplacedWhere(since), _sum: { amount: true }, _count: { _all: true } })
    : [];
  const side = (direction: "INCOMING" | "OUTGOING") => Number(unplaced.find((row) => row.direction === direction)?._sum?.amount ?? 0);
  return {
    places, since,
    unplaced: { count: unplaced.reduce((sum, row) => sum + row._count._all, 0), incoming: side("INCOMING"), outgoing: side("OUTGOING") },
  };
}

// Every count, newest first: who counted, what they found and how far that was from the app.
export async function getMoneyCounts(limit: number) {
  const [rows, total] = await Promise.all([
    prisma.moneyCount.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit }),
    prisma.moneyCount.count(),
  ]);
  const ids = [...new Set(rows.flatMap((row) => row.recordedByUserId ?? []))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const names = new Map(users.map((user) => [user.id, user.name]));
  return {
    total,
    counts: rows.flatMap((row) => {
      if (!isMoneyPlace(row.place)) return [];
      const [counted, expected] = [Number(row.countedAmount), row.expectedAmount == null ? null : Number(row.expectedAmount)];
      return [{ id: row.id, place: row.place, createdAt: row.createdAt, counted, expected, gap: countGap(counted, expected), by: names.get(row.recordedByUserId ?? "") ?? null }];
    }),
  };
}

export type MoneyPlaces = Awaited<ReturnType<typeof getMoneyPlaces>>;

const entrySelect = {
  id: true, type: true, expenseCategory: true, direction: true, amount: true, notes: true, date: true, createdAt: true,
  property: { select: { name: true } },
  tenantLease: { select: { tenant: { select: { name: true } } } },
  payrollRecord: { select: { employee: { select: { name: true } } } },
  guestStay: { select: { guestName: true } },
  utilityBill: { select: { type: true } },
} as const;

type EntryRow = Prisma.TransactionGetPayload<{ select: typeof entrySelect }>;

const toEntry = (row: EntryRow) => ({
  id: row.id, kind: "entry" as const, day: dhakaISO(row.date), createdAt: row.createdAt, date: row.date,
  amount: Number(row.amount) * (row.direction === "INCOMING" ? 1 : -1),
  type: row.type,
  billType: row.utilityBill?.type ?? null,
  expenseCategory: row.expenseCategory,
  who: row.tenantLease?.tenant.name ?? row.payrollRecord?.employee.name ?? row.guestStay?.guestName ?? row.property?.name ?? null,
  notes: row.notes, other: null,
});

// What went in and out of one place since it was last counted (all of it, when never counted).
export async function getPlaceEntries(place: MoneyPlace, limit: number) {
  const count = await latestCount(prisma, place);
  const since = count ? sinceCount(count) : {};
  const [rows, moves] = await Promise.all([
    prisma.transaction.findMany({ where: { method: { in: [...PLACE_METHODS[place]] }, ...since }, select: entrySelect }),
    prisma.moneyTransfer.findMany({ where: { OR: [{ fromPlace: place }, { toPlace: place }], ...since } }),
  ]);
  const all = withBalance([
    ...rows.map(toEntry),
    ...moves.map((move) => {
      const other = move.toPlace === place ? move.fromPlace : move.toPlace;
      return {
        id: move.id, kind: "move" as const, day: dhakaISO(move.date), createdAt: move.createdAt, date: move.date,
        amount: Number(move.amount) * (move.toPlace === place ? 1 : -1),
        type: null, billType: null, expenseCategory: null, who: null, notes: move.notes, other: isMoneyPlace(other) ? other : null,
      };
    }),
  ], count ? Number(count.countedAmount) : null);
  return { entries: all.slice(0, limit), total: all.length };
}

export async function getUnplacedEntries(since: ReturnType<typeof sinceCount>, limit: number) {
  const rows = await prisma.transaction.findMany({
    where: unplacedWhere(since), orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: limit, select: entrySelect,
  });
  return rows.map((row) => ({ ...toEntry(row), balance: null }));
}

export type PlaceEntryRow = Awaited<ReturnType<typeof getPlaceEntries>>["entries"][number];
