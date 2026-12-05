import { test } from "node:test";
import assert from "node:assert/strict";
import { splitRentCash, summarizeReceipts } from "../src/lib/rent-cash";

const row = (forMonth: string, amount: number, day = "2026-12-03") => ({ forMonth, amount, paidOn: new Date(`${day}T00:00:00Z`) });

test("money received in a month is split by the month it pays for", () => {
  const cash = splitRentCash([row("2026-12", 160750), row("2026-11", 35200), row("2026-10", 15200), row("2027-01", 500.1), row("2027-02", 500.2)], "2026-12");
  assert.deepEqual(cash, { total: 212150.3, current: 160750, earlier: 50400, later: 1000.3 });
});

test("a month with no money is all zero", () => {
  assert.deepEqual(splitRentCash([], "2026-12"), { total: 0, current: 0, earlier: 0, later: 0 });
});

test("one line per rent month and day, oldest rent month first", () => {
  const lines = summarizeReceipts(
    [row("2026-12", 100), row("2026-11", 15200), row("2026-11", 20000), row("2026-11", 50, "2026-12-05")],
    (date) => date.toISOString().slice(0, 10),
  );
  assert.deepEqual(lines.map((line) => [line.forMonth, line.amount, line.paidOn.toISOString().slice(0, 10)]), [
    ["2026-11", 35200, "2026-12-03"], ["2026-11", 50, "2026-12-05"], ["2026-12", 100, "2026-12-03"],
  ]);
});
