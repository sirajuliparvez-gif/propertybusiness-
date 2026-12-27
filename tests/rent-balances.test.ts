import assert from "node:assert/strict";
import test from "node:test";
import { leaseStartedBy } from "@/lib/rent-balances";

test("a lease counts from the month it starts in, by Bangladesh time", () => {
  assert.equal(leaseStartedBy(new Date("2027-01-01T00:00:00Z"), "2026-12"), false);
  assert.equal(leaseStartedBy(new Date("2027-01-01T00:00:00Z"), "2027-01"), true);
  assert.equal(leaseStartedBy(new Date("2026-12-20T00:00:00Z"), "2026-12"), true);
  // 1 January, 02:00 in Dhaka is still December in UTC.
  assert.equal(leaseStartedBy(new Date("2026-12-31T20:00:00Z"), "2026-12"), false);
});
