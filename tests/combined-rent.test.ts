import assert from "node:assert/strict";
import test from "node:test";
import { groupReceiptLines, groupRentRows, readCombinedSelection } from "@/lib/combined-rent";
import { multiMonthBalances } from "@/lib/rent-balances";

const row = (id: string, tenantId: string, unitLabel: string, over: Partial<Record<string, unknown>> = {}) => ({
  id, tenantId, propertyId: "m", unitLabel, contactInfo: null, rentStatus: "UNPAID", rentPastDue: false,
  selectedDueAmount: 9600, selectedPaidAmount: 0, overdueAmount: 9600, pastDueAmount: 0, pastDueMonthsCount: 0,
  currentDueDate: null, lastPrintedAt: null, lastReceivedAt: null, readyAt: null, printRevision: 0, ...over,
});

test("shops of one tenant in one market become one row with summed amounts", () => {
  const rows = groupRentRows([row("a", "next", "109"), row("b", "other", "110"), row("c", "next", "211")]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].unitLabel, "109, 211");
  assert.equal(rows[0].overdueAmount, 19200);
  assert.equal(rows[0].shops?.length, 2);
  assert.equal(rows[1].shops, null);
});

test("the combined row is partly paid until every shop is paid", () => {
  const paid = { rentStatus: "PAID", selectedPaidAmount: 9600, overdueAmount: 0 };
  assert.equal(groupRentRows([row("a", "n", "1", paid), row("b", "n", "2")])[0].rentStatus, "PARTIAL");
  assert.equal(groupRentRows([row("a", "n", "1", paid), row("b", "n", "2", paid)])[0].rentStatus, "PAID");
});

test("the same tenant in two markets stays two rows", () => {
  assert.equal(groupRentRows([row("a", "n", "1"), row("b", "n", "1", { propertyId: "other" })]).length, 2);
});

test("a selection is rejected when any amount is missing, too big or repeated", () => {
  const ok = { leaseId: "a", month: "2026-10", amount: "100.50", remainingCents: 20000 };
  assert.deepEqual(readCombinedSelection(JSON.stringify([ok])), [{ leaseId: "a", month: "2026-10", amountCents: 10050, remainingCents: 20000 }]);
  for (const bad of [[], [{ ...ok, amount: "0" }], [{ ...ok, amount: "200.01" }], [{ ...ok, amount: "-1" }], [{ ...ok, month: "x" }], [ok, ok]]) {
    assert.equal(readCombinedSelection(JSON.stringify(bad)), null);
  }
  assert.equal(readCombinedSelection("not json"), null);
});

test("a several-shops receipt has one line per month listing the shop numbers", () => {
  const date = new Date("2026-12-03");
  const line = (unit: string, month: string) => ({ label: "Rent", month, unit, amount: 9600, earlier: 0, chargeTotal: 9600, date });
  const lines = groupReceiptLines([line("109", "2026-10"), line("211", "2026-10"), line("109", "2026-11")], () => "d");
  assert.deepEqual(lines.map((l) => [l.month, l.amount, l.units]), [["2026-10", 19200, ["109", "211"]], ["2026-11", 9600, ["109"]]]);
});

test("shop balances include service charge and skip what is already paid", () => {
  const balances = multiMonthBalances({
    startDate: new Date("2026-10-01"), endDate: null, movedOutAt: null, status: "ACTIVE",
    monthlyRentAmount: 6500, serviceChargeType: "FLAT", serviceChargeValue: 200, rentRates: [],
    rentPayments: [{ month: "2026-10", dueAmount: 6700, paidAmount: 6700 }, { month: "2026-11", dueAmount: 6700, paidAmount: 700 }],
  }, "2026-12").filter(({ month }) => month <= "2026-12");
  assert.deepEqual(balances.map((b) => [b.month, b.remainingCents]), [["2026-11", 600000], ["2026-12", 670000]]);
});

test("the shared bill is ready or printed only when every unit is", () => {
  const when = new Date("2026-12-03");
  const [half] = groupRentRows([row("a", "n", "1", { readyAt: when, printRevision: 2 }), row("b", "n", "2")]);
  assert.equal(half.readyAt, null);
  assert.equal(half.printRevision, 0);
  const [full] = groupRentRows([row("a", "n", "1", { readyAt: when }), row("b", "n", "2", { readyAt: when })]);
  assert.deepEqual(full.readyAt, when);
});

test("rent and utility bills of the same unit and month can be taken together, a bill only once", () => {
  const rent = { leaseId: "a", month: "2026-12", amount: "100", remainingCents: 10000 };
  const bill = { ...rent, billId: "b1" };
  assert.deepEqual(readCombinedSelection(JSON.stringify([rent, bill, { ...bill, billId: "b2" }]))?.map((row) => row.billId), [undefined, "b1", "b2"]);
  assert.equal(readCombinedSelection(JSON.stringify([bill, bill])), null);
  assert.equal(readCombinedSelection(JSON.stringify([{ ...rent, billId: "" }])), null);
});
