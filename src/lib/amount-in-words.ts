// An amount written out in words, as on a cheque or voucher ("পাঁচ হাজার পাঁচশত টাকা মাত্র"),
// so a printed figure cannot be changed by adding a digit. Counted the Bangladeshi way:
// কোটি (10,000,000), লক্ষ (100,000), হাজার, শত.

const BN_0_TO_99 = [
  "শূন্য", "এক", "দুই", "তিন", "চার", "পাঁচ", "ছয়", "সাত", "আট", "নয়",
  "দশ", "এগারো", "বারো", "তেরো", "চৌদ্দ", "পনেরো", "ষোলো", "সতেরো", "আঠারো", "উনিশ",
  "বিশ", "একুশ", "বাইশ", "তেইশ", "চব্বিশ", "পঁচিশ", "ছাব্বিশ", "সাতাশ", "আঠাশ", "উনত্রিশ",
  "ত্রিশ", "একত্রিশ", "বত্রিশ", "তেত্রিশ", "চৌত্রিশ", "পঁয়ত্রিশ", "ছত্রিশ", "সাঁইত্রিশ", "আটত্রিশ", "উনচল্লিশ",
  "চল্লিশ", "একচল্লিশ", "বিয়াল্লিশ", "তেতাল্লিশ", "চুয়াল্লিশ", "পঁয়তাল্লিশ", "ছেচল্লিশ", "সাতচল্লিশ", "আটচল্লিশ", "উনপঞ্চাশ",
  "পঞ্চাশ", "একান্ন", "বাহান্ন", "তিপ্পান্ন", "চুয়ান্ন", "পঞ্চান্ন", "ছাপ্পান্ন", "সাতান্ন", "আটান্ন", "উনষাট",
  "ষাট", "একষট্টি", "বাষট্টি", "তেষট্টি", "চৌষট্টি", "পঁয়ষট্টি", "ছেষট্টি", "সাতষট্টি", "আটষট্টি", "উনসত্তর",
  "সত্তর", "একাত্তর", "বাহাত্তর", "তিয়াত্তর", "চুয়াত্তর", "পঁচাত্তর", "ছিয়াত্তর", "সাতাত্তর", "আটাত্তর", "উনআশি",
  "আশি", "একাশি", "বিরাশি", "তিরাশি", "চুরাশি", "পঁচাশি", "ছিয়াশি", "সাতাশি", "আটাশি", "উননব্বই",
  "নব্বই", "একানব্বই", "বিরানব্বই", "তিরানব্বই", "চুরানব্বই", "পঁচানব্বই", "ছিয়ানব্বই", "সাতানব্বই", "আটানব্বই", "নিরানব্বই",
];

const EN_ONES = [
  "Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen",
];
const EN_TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

type Words = { under100: (n: number) => string; hundred: (n: number) => string; thousand: string; lakh: string; crore: string };

const BN: Words = {
  under100: (n) => BN_0_TO_99[n],
  hundred: (n) => `${BN_0_TO_99[n]}শত`,
  thousand: "হাজার", lakh: "লক্ষ", crore: "কোটি",
};
const EN: Words = {
  under100: (n) => (n < 20 ? EN_ONES[n] : `${EN_TENS[Math.floor(n / 10)]}${n % 10 ? ` ${EN_ONES[n % 10]}` : ""}`),
  hundred: (n) => `${EN_ONES[n]} Hundred`,
  thousand: "Thousand", lakh: "Lakh", crore: "Crore",
};

// A whole number above zero, in words.
function spell(n: number, w: Words): string {
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  if (crore) parts.push(`${spell(crore, w)} ${w.crore}`);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  if (lakh) parts.push(`${w.under100(lakh)} ${w.lakh}`);
  const thousand = Math.floor((n % 100_000) / 1000);
  if (thousand) parts.push(`${w.under100(thousand)} ${w.thousand}`);
  const hundred = Math.floor((n % 1000) / 100);
  if (hundred) parts.push(w.hundred(hundred));
  const rest = n % 100;
  if (rest) parts.push(w.under100(rest));
  return parts.join(" ");
}

// Paisa (cents) to words: "পাঁচ হাজার পাঁচশত টাকা পঞ্চাশ পয়সা মাত্র" / "Five Thousand Five Hundred Taka and Fifty Paisa Only".
export function takaInWords(cents: number, locale: string) {
  const total = Math.round(Math.abs(cents));
  const taka = Math.floor(total / 100);
  const paisa = total % 100;
  if (locale === "bn") {
    const takaPart = `${taka ? spell(taka, BN) : BN.under100(0)} টাকা`;
    return `${takaPart}${paisa ? ` ${BN.under100(paisa)} পয়সা` : ""} মাত্র`;
  }
  const takaPart = `${taka ? spell(taka, EN) : EN.under100(0)} Taka`;
  return `${takaPart}${paisa ? ` and ${EN.under100(paisa)} Paisa` : ""} Only`;
}
