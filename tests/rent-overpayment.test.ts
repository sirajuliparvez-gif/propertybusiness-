import assert from "node:assert/strict";
import test from "node:test";
import { centsToAmount, spreadRentPayment } from "@/lib/rent-overpayment";

const taka = (n: number) => n * 100;

test("the extra goes to the next month as advance", () => {
  const result = spreadRentPayment("2026-11", taka(45000), [
    { month: "2026-11", remainingCents: taka(40000) },
    { month: "2026-12", remainingCents: taka(40000) },
    { month: "2027-01", remainingCents: taka(40000) },
  ]);
  assert.deepEqual(result, {
    rows: [
      { month: "2026-11", amountCents: taka(40000) },
      { month: "2026-12", amountCents: taka(5000) },
    ],
    leftoverCents: 0,
  });
});

test("a large extra fills several months and leaves the last one partly paid", () => {
  const { rows, leftoverCents } = spreadRentPayment("2026-11", taka(100000), [
    { month: "2026-11", remainingCents: taka(40000) },
    { month: "2026-12", remainingCents: taka(40000) },
    { month: "2027-01", remainingCents: taka(40000) },
  ]);
  assert.deepEqual(rows.map((row) => [row.month, row.amountCents / 100]), [
    ["2026-11", 40000], ["2026-12", 40000], ["2027-01", 20000],
  ]);
  assert.equal(leftoverCents, 0);
});

test("the chosen month is filled first, then older dues, then advance", () => {
  const { rows } = spreadRentPayment("2026-11", taka(60000), [
    { month: "2026-09", remainingCents: taka(5000) },
    { month: "2026-10", remainingCents: taka(10000) },
    { month: "2026-11", remainingCents: taka(40000) },
    { month: "2026-12", remainingCents: taka(40000) },
  ]);
  assert.deepEqual(rows.map((row) => [row.month, row.amountCents / 100]), [
    ["2026-11", 40000], ["2026-09", 5000], ["2026-10", 10000], ["2026-12", 5000],
  ]);
});

test("a part-paid month only takes what is left on it", () => {
  const { rows } = spreadRentPayment("2026-11", taka(30000), [
    { month: "2026-11", remainingCents: taka(25000) },
    { month: "2026-12", remainingCents: taka(40000) },
  ]);
  assert.deepEqual(rows.map((row) => row.amountCents / 100), [25000, 5000]);
});

test("money with no month to hold it is reported, not dropped", () => {
  // A tenant who has left: no future months to put advance on.
  const result = spreadRentPayment("2026-10", taka(70000), [{ month: "2026-10", remainingCents: taka(60000) }]);
  assert.deepEqual(result.rows, [{ month: "2026-10", amountCents: taka(60000) }]);
  assert.equal(result.leftoverCents, taka(10000));
});

test("paisa survive the split", () => {
  const { rows } = spreadRentPayment("2026-11", 4_000_050, [
    { month: "2026-11", remainingCents: taka(40000) },
    { month: "2026-12", remainingCents: taka(40000) },
  ]);
  assert.deepEqual(rows.map((row) => centsToAmount(row.amountCents)), ["40000", "0.50"]);
});

test("amounts are written the way the form expects", () => {
  assert.equal(centsToAmount(taka(5000)), "5000");
  assert.equal(centsToAmount(123456), "1234.56");
  assert.equal(centsToAmount(1250), "12.50");
});
