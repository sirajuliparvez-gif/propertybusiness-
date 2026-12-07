import assert from "node:assert/strict";
import test from "node:test";
import { takaInWords } from "@/lib/amount-in-words";

const bn = (taka: number) => takaInWords(Math.round(taka * 100), "bn");
const en = (taka: number) => takaInWords(Math.round(taka * 100), "en");

test("Bengali words follow কোটি, লক্ষ, হাজার, শত", () => {
  assert.equal(bn(5500), "পাঁচ হাজার পাঁচশত টাকা মাত্র");
  assert.equal(bn(100), "একশত টাকা মাত্র");
  assert.equal(bn(99), "নিরানব্বই টাকা মাত্র");
  assert.equal(bn(1_25_000), "এক লক্ষ পঁচিশ হাজার টাকা মাত্র");
  assert.equal(bn(2_05_00_315), "দুই কোটি পাঁচ লক্ষ তিনশত পনেরো টাকা মাত্র");
  assert.equal(bn(150_00_00_000), "একশত পঞ্চাশ কোটি টাকা মাত্র");
  assert.equal(bn(0), "শূন্য টাকা মাত্র");
});

test("paisa are written after the taka", () => {
  assert.equal(bn(1350.5), "এক হাজার তিনশত পঞ্চাশ টাকা পঞ্চাশ পয়সা মাত্র");
  assert.equal(en(0.05), "Zero Taka and Five Paisa Only");
});

test("English words use lakh and crore too", () => {
  assert.equal(en(5500), "Five Thousand Five Hundred Taka Only");
  assert.equal(en(21), "Twenty One Taka Only");
  assert.equal(en(12_34_567), "Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven Taka Only");
  assert.equal(en(1_00_00_000), "One Crore Taka Only");
});
