import assert from "node:assert/strict";
import { test } from "node:test";
import { meterLineResult, meterLines } from "../src/lib/meter-sheet";

const bill = (month: string, meterReading: number | null, more: { meterLabel?: string; tenantLeaseId?: string; amount?: number } = {}) => ({
  month, dueDate: new Date(`${month}-10`), createdAt: new Date(`${month}-10`), amount: more.amount ?? 500, meterReading,
  previousMeterReadingOverride: null, meterLabel: more.meterLabel ?? null, tenantLeaseId: more.tenantLeaseId ?? null,
});
const line = (over: Partial<Parameters<typeof meterLineResult>[0]>) =>
  meterLineResult({ reading: "150", previous: "100", rate: "10", amount: null, fixedAmount: null, ...over });

test("a shop with no bills yet has one plain meter and no previous reading", () => {
  assert.deepEqual(meterLines([], "2026-12", "l1", "2026-10-01"), [{ meterLabel: null, previous: null, done: null }]);
});

test("the previous reading is the last one before the month, whoever the tenant was", () => {
  const bills = [bill("2026-11", 140, { tenantLeaseId: "old" }), bill("2026-09", 100), bill("2026-10", null), bill("2027-01", 300)];
  assert.deepEqual(meterLines(bills, "2026-12", "l1", "2026-10-01"), [{ meterLabel: null, previous: 140, done: null }]);
});

test("a month already billed is shown as done, but not on another tenant's bill", () => {
  const bills = [bill("2026-11", 140), bill("2026-12", 160, { tenantLeaseId: "l1", amount: 200 })];
  assert.deepEqual(meterLines(bills, "2026-12", "l1", "2026-10-01")[0].done, { reading: 160, amount: 200 });
  assert.equal(meterLines(bills, "2026-12", "l2", "2026-10-01")[0].done, null);
});

test("a tenant who came during the month starts from the last tenant's closing reading", () => {
  const closing = { ...bill("2026-12", 500, { tenantLeaseId: "old" }), dueDate: new Date("2026-12-10") };
  for (const last of [closing, { ...closing, tenantLeaseId: null }]) {
    assert.deepEqual(meterLines([bill("2026-11", 400), last], "2026-12", "new", "2026-12-11"), [{ meterLabel: null, previous: 500, done: null }]);
  }
});

test("each named meter keeps its own readings", () => {
  const bills = [bill("2026-11", 140), bill("2026-11", 20, { meterLabel: "মিটার ২" })];
  assert.deepEqual(meterLines(bills, "2026-12", "l1", "2026-10-01").map((item) => [item.meterLabel, item.previous]), [[null, 140], ["মিটার ২", 20]]);
});

test("the money comes from the units and the price", () => {
  assert.deepEqual(line({}), { units: 50, money: "500.00", problem: null, ready: true });
  assert.equal(line({ reading: "100.3", previous: "100.1" }).units, 0.2);
});

test("a typed or fixed amount wins over the worked-out one", () => {
  assert.equal(line({ amount: "450" }).money, "450");
  assert.equal(line({ amount: "450", fixedAmount: "700" }).money, "700");
  assert.equal(line({ previous: "", amount: "450" }).ready, true);
});

test("what cannot be billed says why, and an empty line says nothing", () => {
  assert.equal(line({ reading: "90" }).problem, "meterLess");
  assert.equal(line({ reading: "90", amount: "450" }).problem, "meterLess");
  assert.equal(line({ previous: "" }).problem, "meterNeedsPrevious");
  assert.equal(line({ reading: "100" }).problem, "meterNoUse");
  assert.equal(line({ rate: "" }).problem, "meterNeedsRate");
  assert.deepEqual([line({ reading: "" }).problem, line({ reading: "" }).ready], [null, false]);
});
