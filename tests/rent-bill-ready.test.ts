import assert from "node:assert/strict";
import test from "node:test";
import { groupReadyBills, isBillReady, readBillChoice, readyBillRows, startingChoice } from "@/lib/rent-bill-ready";
import type { RentBillPrintRow } from "@/lib/rent-bill-print";

const at = (day: number) => new Date(Date.UTC(2026, 11, day));

test("a saved bill waits until something newer is printed", () => {
  assert.equal(isBillReady(at(2), null), true);
  assert.equal(isBillReady(at(2), at(1)), true);
  assert.equal(isBillReady(at(2), at(3)), false);
  assert.equal(isBillReady(null, null), false);
});

test("an unknown charge or an empty choice is refused", () => {
  assert.equal(readBillChoice(["RENT", "NOPE"], []), null);
  assert.equal(readBillChoice([], []), null);
  assert.deepEqual(readBillChoice(["RENT", "RENT"], ["x"]), { selected: ["RENT"], arrearsIds: ["x"] });
});

test("the form starts from the saved choice, then from the last print", () => {
  const ready = { selected: ["RENT"], arrearsIds: ["2026-11"], preparedAt: at(2) };
  const print = { rows: [{ key: "ELECTRICITY" }, { key: "ARREARS", lines: [{ id: "b1" }] }], printedAt: at(3) };
  assert.deepEqual(startingChoice(ready, null), { selected: ["RENT"], arrearsIds: ["2026-11"] });
  assert.deepEqual(startingChoice(ready, print), { selected: ["ELECTRICITY"], arrearsIds: ["b1"] });
  assert.equal(startingChoice(null, null), null);
});

const row = (key: RentBillPrintRow["key"]): RentBillPrintRow => ({ key, dueCents: 100, remainingCents: 100, lines: [], readings: [] });

test("a saved bill prints its ticked charges, the service tax and its earlier dues", () => {
  const rows = [row("RENT"), row("ELECTRICITY"), row("GAS"), row("SERVICE_TAX"), row("ARREARS")];
  assert.deepEqual(readyBillRows(rows, { selected: ["RENT", "GAS"], arrearsIds: ["2026-10"] }).map(({ key }) => key),
    ["RENT", "GAS", "SERVICE_TAX", "ARREARS"]);
});

test("a shared bill goes in the print-all list only when every shop of it is ready", () => {
  const shop = (leaseId: string, tenantId: string, propertyId: string, ready: boolean) => ({ leaseId, tenantId, propertyId, ready });
  const { complete, partial } = groupReadyBills([
    shop("a1", "t1", "m1", true), shop("a2", "t1", "m1", true),
    shop("b1", "t2", "m1", true), shop("b2", "t2", "m1", false),
    shop("c1", "t1", "m2", true),
    shop("d1", "t3", "m1", false),
  ]);
  assert.deepEqual(complete.map((group) => group.map(({ leaseId }) => leaseId)), [["a1", "a2"], ["c1"]]);
  assert.deepEqual(partial.map((group) => group.map(({ leaseId }) => leaseId)), [["b1", "b2"]]);
});
