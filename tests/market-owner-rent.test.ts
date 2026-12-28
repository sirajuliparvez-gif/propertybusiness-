import assert from "node:assert/strict";
import test from "node:test";
import { agreementForMonth, ownerRentGroup, ownerRentMonths, type OwnerAgreement, type OwnerRentRow } from "@/lib/market-owner-rent";

const agreement = (over: Partial<OwnerAgreement> = {}): OwnerAgreement =>
  ({ id: "a", startMonth: "2025-01", endMonth: null, active: true, fixedRent: 165000, ...over });
const row = (over: Partial<OwnerRentRow>): OwnerRentRow =>
  ({ agreementId: "a", month: "2026-11", unitId: null, dueAmount: 165000, paidAmount: 0, ...over });
const months = (rows: OwnerRentRow[], agreements = [agreement()], shopRent = 0) =>
  ownerRentMonths({ agreements, shopRent, rows, currentMonth: "2026-12" });
const left = (rows: OwnerRentRow[], agreements?: OwnerAgreement[], shopRent?: number) =>
  months(rows, agreements, shopRent).map((m) => [m.month, m.left]);

test("months are owed from October 2026, not from the agreement's old start date", () => {
  assert.deepEqual(left([]), [["2026-10", 165000], ["2026-11", 165000], ["2026-12", 165000]]);
});

test("paying November leaves October and December owed", () => {
  assert.deepEqual(left([row({ paidAmount: 165000 })]), [["2026-10", 165000], ["2026-11", 0], ["2026-12", 165000]]);
});

test("a part payment leaves the rest of that month", () => {
  assert.deepEqual(months([row({ paidAmount: 100000.5 })])[1], { month: "2026-11", agreementId: "a", due: 165000, paid: 100000.5, left: 64999.5 });
});

test("a month already written down keeps its rent after the rent goes up", () => {
  assert.deepEqual(left([row({ paidAmount: 165000 })], [agreement({ fixedRent: 200000 })]),
    [["2026-10", 200000], ["2026-11", 0], ["2026-12", 200000]]);
});

test("rent set shop by shop: shop payments count toward the month", () => {
  assert.deepEqual(left([row({ unitId: "u1", dueAmount: 10000, paidAmount: 10000 })], [agreement({ fixedRent: null })], 30000),
    [["2026-10", 30000], ["2026-11", 20000], ["2026-12", 30000]]);
});

test("a renewal inside a month is not owed twice, and older months stay with the old agreement", () => {
  const old = agreement({ id: "old", active: false, endMonth: "2026-12" });
  const renewed = agreement({ id: "new", startMonth: "2026-12", fixedRent: 180000 });
  assert.deepEqual(months([], [old, renewed]).map((m) => [m.month, m.agreementId, m.due]),
    [["2026-10", "old", 165000], ["2026-11", "old", 165000], ["2026-12", "new", 180000]]);
});

test("no month is owed outside an agreement", () => {
  assert.deepEqual(left([], [agreement({ startMonth: "2026-12" })]), [["2026-12", 165000]]);
  assert.equal(agreementForMonth([agreement({ active: false })], "2026-12"), null);
  assert.deepEqual(left([], []), []);
});

test("a market with no rent set owes nothing", () => {
  assert.ok(months([], [agreement({ fixedRent: null })]).every((m) => m.due === 0 && m.left === 0));
});

test("the list keeps a market open while any month up to the chosen one is unpaid", () => {
  assert.equal(ownerRentGroup({ due: 165000, left: 65000, olderLeft: 0 }), "due");
  assert.equal(ownerRentGroup({ due: 140000, left: 0, olderLeft: 280000 }), "older");
  assert.equal(ownerRentGroup({ due: 140000, left: 0, olderLeft: 0 }), "done");
  assert.equal(ownerRentGroup({ due: 0, left: 0, olderLeft: 0 }), "notSet");
});
