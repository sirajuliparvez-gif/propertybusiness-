import { test } from "node:test";
import assert from "node:assert/strict";
import { earlierRentTaken, isPaidFor, nextToTake, rentPaidThrough, rentTakenQuestion, sharedPaidThrough } from "../src/lib/rent-paid-through";

const base = { startMonth: "2026-10", billMonths: [] as string[] };
const never = () => false;
const always = () => true;

test("paid up to the month before the first owed one", () => {
  assert.equal(rentPaidThrough({ ...base, owedMonths: ["2027-01", "2027-02"] }), "2026-12");
});

test("months paid ahead stretch it", () => {
  assert.equal(rentPaidThrough({ ...base, owedMonths: ["2027-03", "2027-04"] }), "2027-02");
});

test("in December, November paid but December not: paid through November", () => {
  const paidThrough = rentPaidThrough({ ...base, owedMonths: ["2026-12", "2027-01"] });
  assert.equal(paidThrough, "2026-11");
  assert.equal(isPaidFor(paidThrough, "2026-11"), true, "the November view turns grey");
  assert.equal(isPaidFor(paidThrough, "2026-12"), false, "the December view does not");
  assert.deepEqual(nextToTake(paidThrough!, "2026-12", never), { month: "2026-12", owed: true, late: false }, "the warning names December");
});

test("an older month still owed stops it there", () => {
  assert.equal(rentPaidThrough({ ...base, owedMonths: ["2027-01", "2026-11"] }), "2026-10");
});

test("an unpaid bill counts like owed rent, from its own month", () => {
  assert.equal(rentPaidThrough({ ...base, owedMonths: ["2027-01"], billMonths: ["2026-12"] }), "2026-11");
  assert.equal(rentPaidThrough({ ...base, owedMonths: ["2027-01"], billMonths: ["2026-10"] }), null);
});

test("nothing paid yet: null", () => {
  assert.equal(rentPaidThrough({ ...base, owedMonths: ["2026-10"] }), null);
});

test("a lease that starts later is not paid for before it starts", () => {
  assert.equal(rentPaidThrough({ ...base, startMonth: "2027-01", owedMonths: ["2027-01"] }), null);
});

test("months before the accounts were reset do not count as paid", () => {
  assert.equal(rentPaidThrough({ ...base, startMonth: "2026-01", owedMonths: ["2026-10"] }), null);
});

test("nothing owed at all (a lease with no rent): no month to name", () => {
  assert.equal(rentPaidThrough({ ...base, owedMonths: [] }), null);
});

test("next to take: the month owed, red only once past due", () => {
  assert.deepEqual(nextToTake("2026-11", "2026-12", never), { month: "2026-12", owed: true, late: false });
  assert.deepEqual(nextToTake("2026-11", "2026-12", always), { month: "2026-12", owed: true, late: true });
  assert.deepEqual(nextToTake("2026-10", "2026-12", (month) => month < "2026-12"), { month: "2026-11", owed: true, late: true });
});

test("next to take: with this month paid, the next month in advance", () => {
  assert.deepEqual(nextToTake("2026-12", "2026-12", always), { month: "2027-01", owed: false, late: false });
  assert.deepEqual(nextToTake("2027-02", "2026-12", always), { month: "2027-03", owed: false, late: false });
});

test("several shops: only as far as the least", () => {
  assert.equal(sharedPaidThrough(["2027-02", "2026-12"]), "2026-12");
  assert.equal(sharedPaidThrough(["2027-02", null]), null);
  assert.equal(sharedPaidThrough([]), null);
});

test("the button for a month is done only up to the paid month", () => {
  assert.equal(isPaidFor("2026-12", "2026-12"), true);
  assert.equal(isPaidFor("2026-12", "2027-01"), false);
  assert.equal(isPaidFor(null, "2026-12"), false);
});

test("rent for earlier months taken this month: one line per month, oldest first", () => {
  const taken = earlierRentTaken([
    { forMonth: "2026-11", amount: 3000.5, paidOn: new Date("2026-12-01") },
    { forMonth: "2026-10", amount: 2000, paidOn: new Date("2026-12-02") },
    { forMonth: "2026-11", amount: 1000.25, paidOn: new Date("2026-12-05") },
    { forMonth: "2026-12", amount: 9000, paidOn: new Date("2026-12-06") },
  ], "2026-12");
  assert.deepEqual(taken.map((row) => [row.forMonth, row.amount, row.paidOn.toISOString().slice(0, 10)]), [
    ["2026-10", 2000, "2026-12-02"],
    ["2026-11", 4000.75, "2026-12-05"],
  ]);
});

test("only this month's own rent taken, or nothing: no question", () => {
  assert.deepEqual(earlierRentTaken([{ forMonth: "2026-12", amount: 9000, paidOn: new Date("2026-12-06") }], "2026-12"), []);
  assert.deepEqual(earlierRentTaken([], "2026-12"), []);
});

test("dates sent from the server as text still work", () => {
  const taken = earlierRentTaken([{ forMonth: "2026-11", amount: 10, paidOn: "2026-12-03T00:00:00.000Z" as unknown as Date }], "2026-12");
  assert.equal(taken[0].paidOn instanceof Date, true);
});

const novemberTaken = [{ forMonth: "2026-11", amount: 9000, paidOn: new Date("2026-12-02") }];

test("the question: this month's rent right after last month's came in", () => {
  const ask = rentTakenQuestion({ month: "2026-12", thisMonth: "2026-12", paidThrough: "2026-11", receipts: novemberTaken });
  assert.deepEqual(ask.map((row) => row.forMonth), ["2026-11"]);
});

test("no question while an older month is still owed: that is collecting dues", () => {
  // Part of October came in this month; October is still owed.
  const receipts = [{ forMonth: "2026-10", amount: 3000, paidOn: new Date("2026-12-03") }];
  assert.deepEqual(rentTakenQuestion({ month: "2026-12", thisMonth: "2026-12", paidThrough: "2026-09", receipts }), []);
  assert.deepEqual(rentTakenQuestion({ month: "2026-12", thisMonth: "2026-12", paidThrough: null, receipts }), []);
});

test("no question for another month than this one", () => {
  assert.deepEqual(rentTakenQuestion({ month: "2026-11", thisMonth: "2026-12", paidThrough: "2026-10", receipts: novemberTaken }), []);
});
