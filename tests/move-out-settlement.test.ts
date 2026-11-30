import assert from "node:assert/strict";
import test from "node:test";
import { duesUpTo, isMoveOutSettleMode, planMoveOutSettlement } from "@/lib/move-out-settlement";

const dues = [
  { month: "2026-10", gap: 60000 },
  { month: "2026-11", gap: 60000 },
];

test("only the months up to the move-out month are owed", () => {
  assert.deepEqual(duesUpTo(dues, "2026-10").map((due) => due.month), ["2026-10"]);
  assert.equal(duesUpTo(dues, "2026-09").length, 0);
});

test("leaving dues keeps the whole deposit refundable", () => {
  const plan = planMoveOutSettlement({ dues, deposit: 500000, mode: "leave" });
  assert.deepEqual([plan.total, plan.applied, plan.stillDue, plan.depositLeft], [120000, 0, 120000, 500000]);
  assert.equal(plan.allocations.length, 0);
});

test("taking dues from the deposit lowers what can be refunded", () => {
  const plan = planMoveOutSettlement({ dues, deposit: 500000, mode: "deposit" });
  assert.deepEqual([plan.applied, plan.stillDue, plan.depositLeft], [120000, 0, 380000]);
  assert.deepEqual(plan.allocations.map((a) => [a.month, a.amount]), [["2026-10", 60000], ["2026-11", 60000]]);
});

test("a small deposit pays the oldest month first and the rest stays due", () => {
  const plan = planMoveOutSettlement({ dues, deposit: 70000, mode: "deposit" });
  assert.deepEqual([plan.applied, plan.stillDue, plan.depositLeft], [70000, 50000, 0]);
  assert.deepEqual(plan.allocations.map((a) => [a.month, a.amount]), [["2026-10", 60000], ["2026-11", 10000]]);
});

test("cash settles everything and leaves the deposit alone", () => {
  const plan = planMoveOutSettlement({ dues, deposit: 0, mode: "cash" });
  assert.deepEqual([plan.applied, plan.stillDue, plan.depositLeft], [120000, 0, 0]);
});

test("only the three known modes are accepted", () => {
  assert.ok(isMoveOutSettleMode("deposit"));
  assert.ok(!isMoveOutSettleMode("waive"));
  assert.ok(!isMoveOutSettleMode(null));
});
