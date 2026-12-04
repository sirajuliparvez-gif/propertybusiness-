import assert from "node:assert/strict";
import test from "node:test";

import { summarizeByMonth } from "@/lib/transaction-months";

const row = (date: string, type: string, amount: number, isIncomeRow = false) => ({ date: new Date(date), type, amount, isIncomeRow });

test("months are Bangladesh months, newest first, and only real income and expense are added", () => {
  assert.deepEqual(summarizeByMonth([
    row("2026-10-05T04:00:00Z", "RENT_RECEIVED_FROM_TENANT", 1000.1, true),
    // 1 November, 02:00 in Dhaka.
    row("2026-10-31T20:00:00Z", "RENT_RECEIVED_FROM_TENANT", 500.2, true),
    row("2026-11-03T04:00:00Z", "MAINTENANCE_EXPENSE", 700),
    row("2026-11-04T04:00:00Z", "DOWNPAYMENT_RECEIVED_FROM_TENANT", 9000),
  ]), [
    { month: "2026-11", income: 500.2, expense: 700, count: 3, net: -199.8 },
    { month: "2026-10", income: 1000.1, expense: 0, count: 1, net: 1000.1 },
  ]);
});
