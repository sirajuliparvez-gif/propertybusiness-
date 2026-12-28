import assert from "node:assert/strict";
import test from "node:test";
import { balanceOf, countGap, dayStart, parseCount, sinceCount, withBalance } from "@/lib/money-places";

test("only what was written after a count, and not for an earlier day, is added to it", () => {
  const count = { startsAt: dayStart("2026-12-28"), createdAt: new Date("2026-12-28T10:00:00Z") };
  assert.deepEqual(sinceCount(count), { date: { gte: count.startsAt }, createdAt: { gt: count.createdAt } });
  assert.equal(balanceOf(25000, { incoming: 0, outgoing: 0 }), 25000);
  assert.equal(balanceOf(25000, { incoming: 8000, outgoing: 2500.5 }), 30499.5);
});

test("paisa add up without drifting", () => {
  assert.equal(balanceOf(0.1, { incoming: 0.2, outgoing: 0 }), 0.3);
});

test("a count says how far it was from the app, and a first count says nothing", () => {
  assert.equal(countGap(45000, 50000), -5000);
  assert.equal(countGap(50000.3, 50000.1), 0.2);
  assert.equal(countGap(0, 0), 0);
  assert.equal(countGap(100, null), null);
});

test("zero is a count, blank is not, and anything else is refused", () => {
  assert.equal(parseCount("0"), 0);
  assert.equal(parseCount(" "), null);
  assert.equal(parseCount(null), null);
  assert.equal(parseCount("1200.50"), 1200.5);
  for (const bad of ["-5", "abc", "1.234", "1e5"]) assert.equal(parseCount(bad), "invalid");
});

test("a day starts at midnight in Bangladesh", () => {
  assert.equal(dayStart("2026-12-28").toISOString(), "2026-12-27T18:00:00.000Z");
});

test("each entry shows what was there after it, newest first", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 28, 5, minute));
  const rows = [
    { id: "c", day: "2026-12-28", createdAt: at(1), amount: 300 },
    { id: "a", day: "2026-12-27", createdAt: at(9), amount: 500 },
    { id: "b", day: "2026-12-28", createdAt: at(0), amount: -200 },
  ];
  assert.deepEqual(withBalance(rows, 1000).map((row) => [row.id, row.balance]), [["c", 1600], ["b", 1300], ["a", 1500]]);
  assert.deepEqual(withBalance(rows, null).map((row) => row.balance), [null, null, null]);
});
