import assert from "node:assert/strict";
import test from "node:test";
import { isCombinedUnitLabel } from "@/lib/unit-label-key";
import { splitAmount } from "@/lib/unit-split";

test("split shares add up to exactly what the one unit had", () => {
  assert.deepEqual(splitAmount(5000, 2), [2500, 2500]);
  assert.deepEqual(splitAmount(100, 3), [33.34, 33.33, 33.33]);
});

test("only a number naming several shops can be split", () => {
  for (const label of ["১২-১৩", "৯-১০-১১", "4-5", "9, 10", "১ + ২"]) assert.equal(isCombinedUnitLabel(label), true, label);
  for (const label of ["১০৯", "০৮/এ", "৩০৮/বি", "A-", "-5", "Shop 5"]) assert.equal(isCombinedUnitLabel(label), false, label);
});
