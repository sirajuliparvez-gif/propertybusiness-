import assert from "node:assert/strict";
import test from "node:test";
import { checkMoveOutDate, isISODate, lastRentMonth } from "@/lib/move-out-date";
import { buildRentLedger, totalOverdue } from "@/lib/rent-ledger";

const base = { todayISO: "2026-11-30", leaseStartISO: "2025-01-01" };

test("a past date inside the lease is accepted", () => {
  assert.equal(checkMoveOutDate({ ...base, moveOutISO: "2026-10-31" }), null);
  assert.equal(checkMoveOutDate({ ...base, moveOutISO: "2026-11-30" }), null);
});

test("bad, future and before-start dates are refused", () => {
  assert.equal(checkMoveOutDate({ ...base, moveOutISO: "" }), "invalidDate");
  assert.equal(checkMoveOutDate({ ...base, moveOutISO: "2026-02-30" }), "invalidDate");
  assert.equal(checkMoveOutDate({ ...base, moveOutISO: "31/10/2026" }), "invalidDate");
  assert.equal(checkMoveOutDate({ ...base, moveOutISO: "2026-12-01" }), "future");
  assert.equal(checkMoveOutDate({ ...base, moveOutISO: "2024-12-31" }), "beforeStart");
});

test("the old tenant's last month must come before the next tenant's first month", () => {
  // The next tenant started on 1 October: leaving any day in October would charge both for October.
  const next = { ...base, nextLeaseStartISO: "2026-10-01" };
  assert.equal(checkMoveOutDate({ ...next, moveOutISO: "2026-10-01" }), "overlapsNext");
  assert.equal(checkMoveOutDate({ ...next, moveOutISO: "2026-11-18" }), "overlapsNext");
  assert.equal(checkMoveOutDate({ ...next, moveOutISO: "2026-09-30" }), null);
});

test("a date before a month whose rent was already received is refused", () => {
  assert.equal(checkMoveOutDate({ ...base, moveOutISO: "2026-10-31", latestPaidMonth: "2026-11" }), "laterRentPaid");
  assert.equal(checkMoveOutDate({ ...base, moveOutISO: "2026-11-05", latestPaidMonth: "2026-11" }), null);
});

test("the last charged month is the month of the date", () => {
  assert.equal(lastRentMonth("2026-10-31"), "2026-10");
  assert.equal(lastRentMonth("2026-11-01"), "2026-11");
  assert.ok(isISODate("2028-02-29"));
  assert.ok(!isISODate("2026-02-29"));
});

// Move-out dates are stored as UTC midnight (new Date("YYYY-MM-DD")). The ledger must end in that
// same month on a UTC server (Vercel) and in Dhaka, not spill into the next month or stop early.
test("a stored move-out of 31 October charges October and not November", () => {
  const ledger = buildRentLedger(new Date("2025-01-01"), 60000, [], new Date("2026-10-31"), 10);
  assert.deepEqual(ledger.map((entry) => entry.month), ["2026-10"]);
  assert.equal(totalOverdue(ledger), 60000);
});

test("a stored move-out of 1 November charges November too", () => {
  const ledger = buildRentLedger(new Date("2025-01-01"), 60000, [], new Date("2026-11-01"), 10);
  assert.deepEqual(ledger.map((entry) => entry.month), ["2026-10", "2026-11"]);
});

test("a move-out before tracking started leaves nothing owed", () => {
  const ledger = buildRentLedger(new Date("2025-01-01"), 13000, [], new Date("2026-09-30"), 10);
  assert.equal(totalOverdue(ledger), 0);
});
