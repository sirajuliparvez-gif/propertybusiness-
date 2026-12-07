import assert from "node:assert/strict";
import test from "node:test";
import { banglaSpellings } from "@/lib/bangla-spelling";

const single = "ভাড়া"; // ভাড়া typed with the one-character ড়
const pair = "ভাড়া"; // ভাড়া typed as ড + dot

test("a word typed either way is searched both ways", () => {
  assert.deepEqual(new Set(banglaSpellings(single)), new Set([single, pair]));
  assert.deepEqual(new Set(banglaSpellings(pair)), new Set([single, pair]));
});

test("text without these letters is searched once", () => {
  assert.deepEqual(banglaSpellings("Unit 4"), ["Unit 4"]);
});

test("the list filters match the two forms after NFC", () => {
  assert.ok(single.normalize("NFC").includes(pair.normalize("NFC")));
});
