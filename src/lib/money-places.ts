// Where the company's money sits. Each place starts from what someone counted there; every entry
// since then, and every move between places, is added or taken off.
export const MONEY_PLACES = ["CASH", "BKASH", "NAGAD", "BANK"] as const;
export type MoneyPlace = (typeof MONEY_PLACES)[number];

export const isMoneyPlace = (value: unknown): value is MoneyPlace => MONEY_PLACES.includes(value as MoneyPlace);

// A cheque ends up in the bank, so it is counted there.
export const PLACE_METHODS = { CASH: ["CASH"], BKASH: ["BKASH"], NAGAD: ["NAGAD"], BANK: ["BANK", "BANK_CHECK"] } as const;

// Midnight in Bangladesh of a "YYYY-MM-DD" day, the same boundary the month pages use.
export const dayStart = (iso: string) => new Date(`${iso}T00:00:00+06:00`);

const cents = (amount: number) => Math.round(amount * 100);

export type Flow = { incoming: number; outgoing: number };

export function balanceOf(counted: number, { incoming, outgoing }: Flow) {
  return (cents(counted) + cents(incoming) - cents(outgoing)) / 100;
}

// How far a count was from what the app said: below zero is money missing. Null for a first count.
export const countGap = (counted: number, expected: number | null) => (expected == null ? null : (cents(counted) - cents(expected)) / 100);

// The entries to add on top of a count: written after it, and not for an earlier day, since that
// money had already come or gone when someone counted.
export const sinceCount = (count: { startsAt: Date; createdAt: Date }) => ({ date: { gte: count.startsAt }, createdAt: { gt: count.createdAt } });

// A counted amount may be zero (an empty cash box); left blank means that place was not counted.
export function parseCount(raw: string | null): number | null | "invalid" {
  const text = (raw ?? "").trim();
  if (text === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return "invalid";
  const value = Number(text);
  return value <= 1_000_000_000 ? value : "invalid";
}

export type PlaceEntry = { id: string; day: string; createdAt: Date; amount: number };

// Entries of one place, newest first, each with what was there right after it. `amount` is
// negative for money going out; without a count there is no balance to show.
export function withBalance<T extends PlaceEntry>(entries: T[], counted: number | null): (T & { balance: number | null })[] {
  let running = cents(counted ?? 0);
  return [...entries]
    .sort((a, b) => a.day.localeCompare(b.day) || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
    .map((entry) => {
      running += cents(entry.amount);
      return { ...entry, balance: counted == null ? null : running / 100 };
    })
    .reverse();
}
