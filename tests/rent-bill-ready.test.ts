import assert from "node:assert/strict";
import test from "node:test";
import { isBillReady, readBillChoice, startingChoice } from "@/lib/rent-bill-ready";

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
