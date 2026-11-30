// Rules for the day a tenant left. The rent ledger charges the whole month of the move-out date
// (it runs through the month of `movedOutAt`), so the checks here are made by month, not by day.

const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export type MoveOutDateError = "invalidDate" | "future" | "beforeStart" | "overlapsNext" | "laterRentPaid";

export function isISODate(value: string | null | undefined): value is string {
  if (!value || !ISO_DATE.test(value)) return false;
  // Refuses days a month does not have, such as 2026-02-30.
  return new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

// The last month rent is charged for when the tenant left on this day.
export function lastRentMonth(moveOutISO: string): string {
  return moveOutISO.slice(0, 7);
}

export function checkMoveOutDate({
  moveOutISO,
  todayISO,
  leaseStartISO,
  nextLeaseStartISO = null,
  latestPaidMonth = null,
}: {
  moveOutISO: string | null | undefined;
  todayISO: string;
  leaseStartISO: string;
  // Start of the tenant who took the unit after this one, if any.
  nextLeaseStartISO?: string | null;
  // Latest month this lease has rent recorded as received for.
  latestPaidMonth?: string | null;
}): MoveOutDateError | null {
  if (!isISODate(moveOutISO)) return "invalidDate";
  if (moveOutISO > todayISO) return "future";
  if (moveOutISO < leaseStartISO) return "beforeStart";
  const lastMonth = lastRentMonth(moveOutISO);
  // Two tenants must not both be charged for the same month of one unit.
  if (nextLeaseStartISO && lastMonth >= nextLeaseStartISO.slice(0, 7)) return "overlapsNext";
  // Rent already received for a later month would drop out of the ledger.
  if (latestPaidMonth && latestPaidMonth > lastMonth) return "laterRentPaid";
  return null;
}
