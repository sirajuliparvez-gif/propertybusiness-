// The lines of an expense bill (voucher): what was bought or paid for, how many, at what price.
// Kept free of the database so the form and the server add up the same way.

export const MAX_VOUCHER_ITEMS = 30;

export type VoucherItemInput = { description: string; quantity: string; unitPrice: string };
export type VoucherItem = { description: string; quantity: number; unitPrice: number; lineCents: number };

export type VoucherItemsResult =
  | { ok: true; items: VoucherItem[]; totalCents: number }
  | { ok: false; error: "itemDescription" | "itemQuantity" | "itemPrice" | "tooManyItems" };

const BENGALI_DIGITS = "০১২৩৪৫৬৭৮৯";

// Bengali digits and thousands commas are typed as often as plain digits.
function toNumber(value: string) {
  const plain = value.trim().replace(/[০-৯]/g, (d) => String(BENGALI_DIGITS.indexOf(d))).replace(/,/g, "");
  if (plain === "" || !/^\d+(\.\d+)?$/.test(plain)) return null;
  return Number(plain);
}

// One line's money in paisa, rounded once, so the lines always add up to the total shown.
export function lineCents(quantity: number, unitPrice: number) {
  return Math.round(quantity * unitPrice * 100);
}

// Blank rows are skipped. A missing count means one. A line needs a name and a price above zero.
export function parseVoucherItems(rows: VoucherItemInput[]): VoucherItemsResult {
  const filled = rows.filter((row) => row.description.trim() || row.quantity.trim() || row.unitPrice.trim());
  if (filled.length > MAX_VOUCHER_ITEMS) return { ok: false, error: "tooManyItems" };
  const items: VoucherItem[] = [];
  for (const row of filled) {
    const description = row.description.trim();
    if (!description) return { ok: false, error: "itemDescription" };
    const quantity = row.quantity.trim() === "" ? 1 : toNumber(row.quantity);
    if (quantity == null || quantity <= 0 || quantity > 1_000_000) return { ok: false, error: "itemQuantity" };
    const unitPrice = toNumber(row.unitPrice);
    if (unitPrice == null || unitPrice <= 0 || unitPrice > 1_000_000_000) return { ok: false, error: "itemPrice" };
    items.push({ description: description.slice(0, 200), quantity, unitPrice, lineCents: lineCents(quantity, unitPrice) });
  }
  return { ok: true, items, totalCents: items.reduce((sum, item) => sum + item.lineCents, 0) };
}

// The printed number: a letter, the year and a running count, e.g. খ-2026-007.
export function voucherNumber(prefix: string, year: number, serial: number) {
  return `${prefix}-${year}-${String(serial).padStart(3, "0")}`;
}
