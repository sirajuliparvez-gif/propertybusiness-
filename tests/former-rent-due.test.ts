import assert from "node:assert/strict";
import test from "node:test";
import { buildRentLedger, totalOverdue } from "@/lib/rent-ledger";

// The "Moved out" lists show totalOverdue() of a ledger that ends at the move-out date;
// this is the same figure the Rent arrears report gives a former tenant.
test("a moved-out tenant owes the months up to the move-out month and nothing after", () => {
  const ledger = buildRentLedger(new Date(2026, 8, 1), 1000, [
    { id: "p", month: "2026-09", dueAmount: 1000, paidAmount: 100, status: "PARTIAL", dueDate: new Date(2026, 8, 10), paidAt: null },
  ], new Date(2026, 9, 15), 10);
  assert.deepEqual(ledger.map((entry) => entry.month), ["2026-09", "2026-10"]);
  assert.equal(totalOverdue(ledger), 1900);
});

test("a tenant who left before dues were tracked owes nothing that was never recorded", () => {
  assert.equal(totalOverdue(buildRentLedger(new Date(2025, 0, 1), 6500, [], new Date(2026, 8, 1), 10)), 0);
});
