import assert from "node:assert/strict";
import test from "node:test";
import { compareUnitLabels, sortByUnitLabel } from "@/lib/unit-label-key";

test("unit numbers sort the way they are counted, not letter by letter", () => {
  const labels = ["১২-১৩", "১", "১৯-২০-২১", "২", "৯-১০-১১", "১৪-১৫", "৩", "১৬", "৪-৫"];
  assert.deepEqual([...labels].sort(compareUnitLabels), ["১", "২", "৩", "৪-৫", "৯-১০-১১", "১২-১৩", "১৪-১৫", "১৬", "১৯-২০-২১"]);
});

test("Bengali and English numbers sort together", () => {
  assert.deepEqual(["৪০৮", "12", "৩", "Unit 2", "Unit 10"].sort(compareUnitLabels), ["৩", "12", "৪০৮", "Unit 2", "Unit 10"]);
});

test("rows of the same unit keep their order", () => {
  const rows = [{ unit: "১২", n: 1 }, { unit: "২", n: 2 }, { unit: "১২", n: 3 }, { unit: "২", n: 4 }];
  assert.deepEqual(sortByUnitLabel(rows, (row) => row.unit).map((row) => row.n), [2, 4, 1, 3]);
});
