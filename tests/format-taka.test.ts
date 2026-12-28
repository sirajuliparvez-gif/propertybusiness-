import assert from "node:assert/strict";
import test from "node:test";
import { formatTaka } from "@/lib/format";

test("a loss has its minus sign before the taka sign", () => {
  assert.equal(formatTaka(-162000), "−৳1,62,000");
  assert.equal(formatTaka(162000), "৳1,62,000");
  assert.equal(formatTaka(0), "৳0");
  assert.equal(formatTaka(-0), "৳0");
  // Paisa is never rounded away, and a loss too small to show is not "−৳0".
  assert.equal(formatTaka(-0.2), "−৳0.20");
  assert.equal(formatTaka(-0.2, 0), "৳0");
});
