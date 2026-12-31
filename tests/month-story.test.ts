import assert from "node:assert/strict";
import test from "node:test";

import { cashSteps, splitByMoney } from "@/lib/month-story";
import { OWNER_EXPENSE_KEYS, summarizeOwnerReport } from "@/lib/owner-report";

const none = summarizeOwnerReport([], ["2026-12"]).outside;
const sum = (steps: { amount: number }[]) => Math.round(steps.reduce((total, step) => total + step.amount * 100, 0)) / 100;

test("a loss and the cash in hand are joined by deposits and tenants' bill money", () => {
  const steps = cashSteps({
    opening: 356000, closing: 304500, profit: -162000, ourBillShare: 0,
    outside: { ...none, advanceReceived: 135000, advanceRefunded: 25000, billPaidBack: 500 },
  });
  assert.deepEqual(steps, [{ key: "tenantAdvance", amount: 110000 }, { key: "bills", amount: 500 }]);
});

test("our own part of a bill is a cost, but its money has not left yet", () => {
  // Tenant paid 700 of a 1,000 bill, 300 is ours; the office is not paid.
  const steps = cashSteps({ opening: 0, closing: 700, profit: -300, ourBillShare: 300, outside: { ...none, billPaidBack: 700 } });
  assert.deepEqual(steps, [{ key: "bills", amount: 1000 }]);
  // The office paid in full: nothing is left over.
  assert.deepEqual(cashSteps({ opening: 0, closing: -300, profit: -300, ourBillShare: 300, outside: { ...none, billPaidBack: 700, billPaidOut: 1000 } }), []);
});

test("the owner's withdrawal is taken off the cash, and paisa stay exact", () => {
  const steps = cashSteps({ opening: 0.1, closing: 0.3, profit: 100.2, ourBillShare: 0, outside: { ...none, withdrawal: 100 } });
  assert.deepEqual(steps, [{ key: "withdrawal", amount: -100 }]);
});

test("money with no name is shown instead of a sum that does not add up", () => {
  const input = { opening: 10, closing: 100, profit: 50, ourBillShare: 0, outside: none };
  const steps = cashSteps(input);
  assert.deepEqual(steps, [{ key: "rest", amount: 40 }]);
  assert.equal(input.opening + input.profit + sum(steps), input.closing);
});

test("lines without money are only named", () => {
  const split = splitByMoney(OWNER_EXPENSE_KEYS, { landlordRent: 405000, salary: 3000, bills: 0, repair: 0, other: 0 });
  assert.deepEqual(split.lines.map((line) => line.key), ["landlordRent", "salary"]);
  assert.deepEqual(split.empty, ["bills", "repair", "other"]);
});
