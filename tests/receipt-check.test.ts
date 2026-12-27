import assert from "node:assert/strict";
import test from "node:test";
import { receiptCheckAfterRemoval } from "@/lib/receipt-check";
import { utilityTypeLabelKey } from "@/lib/utility-type-label";

// The receipt from the case that started this: November rent and electricity on one printed bill.
const check = {
  receivedCents: 7251250,
  lines: [
    { id: "2026-11", dueDate: null, paidCents: 7200000, utilityType: null, expectedCents: 7200000 },
    { id: "bill-nov", dueDate: "2026-11-18", paidCents: 51250, utilityType: "ELECTRICITY", expectedCents: 51250 },
  ],
};

test("deleting only the rent keeps the bill money on the receipt", () => {
  const next = receiptCheckAfterRemoval(check, [{ id: "2026-11", utility: false, cents: 7200000 }]);
  assert.equal(next.receivedCents, 51250);
  assert.deepEqual(next.lines?.map((line) => (line as { paidCents: number }).paidCents), [0, 51250]);
});

test("deleting rent and the bill money together empties the tally", () => {
  const next = receiptCheckAfterRemoval(check, [
    { id: "2026-11", utility: false, cents: 7200000 },
    { id: "bill-nov", utility: true, cents: 51250 },
  ]);
  assert.equal(next.receivedCents, 0);
  assert.deepEqual(next.lines?.map((line) => (line as { paidCents: number }).paidCents), [0, 0]);
});

test("a part of a bill payment taken back lowers that line only by that much", () => {
  const next = receiptCheckAfterRemoval(check, [{ id: "bill-nov", utility: true, cents: 1250 }]);
  assert.equal(next.receivedCents, 7250000);
  assert.equal((next.lines?.[1] as { paidCents: number }).paidCents, 50000);
});

test("a bill id that matches a rent month string is not confused with the rent line", () => {
  const next = receiptCheckAfterRemoval(check, [{ id: "2026-11", utility: true, cents: 100 }]);
  assert.equal((next.lines?.[0] as { paidCents: number }).paidCents, 7200000);
});

test("every bill type has a label, unknown ones fall back to other", () => {
  assert.equal(utilityTypeLabelKey("ELECTRICITY"), "utilityTypeElectricity");
  assert.equal(utilityTypeLabelKey("SERVICE_TAX"), "utilityTypeServiceTax");
  assert.equal(utilityTypeLabelKey("SOMETHING"), "utilityTypeOther");
});
