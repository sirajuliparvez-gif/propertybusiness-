import assert from "node:assert/strict";
import test from "node:test";
import { toLatinDigits, toLatinNumber } from "@/lib/latin-digits";

test("Bengali digits become English ones", () => {
  assert.equal(toLatinDigits("৫০০"), "500");
  assert.equal(toLatinDigits("৳১২,৩৪৫.৬৭"), "৳12,345.67");
});

test("a number box keeps only a usable number", () => {
  assert.equal(toLatinNumber("৫০০"), "500");
  assert.equal(toLatinNumber("১,০০,০০০"), "100000");
  assert.equal(toLatinNumber("৳ 40,000"), "40000");
  assert.equal(toLatinNumber("12.5.3"), "12.53");
  assert.equal(toLatinNumber("-২৫"), "-25");
  assert.equal(toLatinNumber("abc"), "");
  assert.equal(toLatinNumber(""), "");
});
