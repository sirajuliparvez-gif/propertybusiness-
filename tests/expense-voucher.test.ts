import assert from "node:assert/strict";
import test from "node:test";
import { MAX_VOUCHER_ITEMS, parseVoucherItems, voucherNumber } from "@/lib/expense-voucher";

const row = (description: string, quantity: string, unitPrice: string) => ({ description, quantity, unitPrice });

test("lines add up, blank rows are skipped and a missing count means one", () => {
  const result = parseVoucherItems([
    row("সিমেন্ট", "2", "550"),
    row("", "", ""),
    row("মিস্ত্রির মজুরি", "", "1,200"),
    row("রড", "২.৫", "৮০"),
  ]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.items.map((item) => [item.description, item.quantity, item.unitPrice]), [
    ["সিমেন্ট", 2, 550], ["মিস্ত্রির মজুরি", 1, 1200], ["রড", 2.5, 80],
  ]);
  assert.equal(result.totalCents, 250000);
});

test("paisa are rounded per line so the lines match the total", () => {
  const result = parseVoucherItems([row("তার", "3", "33.335"), row("টেপ", "1", "0.005")]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.items.map((item) => item.lineCents), [10001, 1]);
  assert.equal(result.totalCents, 10002);
});

test("a line without a name, a count or a price is refused", () => {
  assert.deepEqual(parseVoucherItems([row("", "1", "50")]), { ok: false, error: "itemDescription" });
  assert.deepEqual(parseVoucherItems([row("বালু", "0", "50")]), { ok: false, error: "itemQuantity" });
  assert.deepEqual(parseVoucherItems([row("বালু", "x", "50")]), { ok: false, error: "itemQuantity" });
  assert.deepEqual(parseVoucherItems([row("বালু", "1", "")]), { ok: false, error: "itemPrice" });
  assert.deepEqual(parseVoucherItems([row("বালু", "1", "-5")]), { ok: false, error: "itemPrice" });
});

test("no lines is allowed, too many is not", () => {
  assert.deepEqual(parseVoucherItems([row("", "", "")]), { ok: true, items: [], totalCents: 0 });
  const many = Array.from({ length: MAX_VOUCHER_ITEMS + 1 }, (_, i) => row(`জিনিস ${i}`, "1", "10"));
  assert.deepEqual(parseVoucherItems(many), { ok: false, error: "tooManyItems" });
});

test("the voucher number pads the count", () => {
  assert.equal(voucherNumber("খ", 2026, 7), "খ-2026-007");
  assert.equal(voucherNumber("E", 2026, 1234), "E-2026-1234");
});
