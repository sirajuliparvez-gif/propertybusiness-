import { dhakaTodayISO } from "@/lib/dhaka-time";
import { toLatinDigits } from "@/lib/latin-digits";
import { MAX_MONEY_AMOUNT } from "@/lib/money-input";
import { isValidTransactionDate } from "@/lib/transaction-edit";
import { isKnownUtilityType, isServiceTaxLabel, parsePaymentMethod } from "./enums";
import { headerKey, rowNumber } from "./excel-utils";
import type { RawRow, RowError } from "./types";

// Every cell is read here once, before anything is written. A cell that cannot be understood stops its
// row with a message: read as "empty" instead, a payment typed as "দশ হাজার" was left out without a word.
const NUMBERS = [
  "বকেয়া পরিমাণ", "পরিশোধিত পরিমাণ", "পরিমাণ", "পরিমাণ পরিশোধিত", "মাসিক ভাড়া", "ডাউনপেমেন্ট", "বেতন", "সাইজ", "সাইজ (ঐচ্ছিক)",
  "ইউনিট সংখ্যা", "সার্ভিস চার্জের মান", "মাসিক ভাড়া (শুধু ফিক্সড হলে)", "অগ্রিম/ডাউনপেমেন্ট (শুধু ফিক্সড হলে)",
  "মালিকের ভাড়া/ইউনিট (শুধু প্রতি-ইউনিট হলে)", "মালিকের ভাড়া (ঐচ্ছিক)", "মালিকের ডাউনপেমেন্ট (ঐচ্ছিক)", "টেন্যান্টের ডিফল্ট ভাড়া",
  "টেন্যান্টের ডিফল্ট ভাড়া (ঐচ্ছিক)", "টেন্যান্টের ডিফল্ট ডাউনপেমেন্ট", "টেন্যান্টের ডিফল্ট ডাউনপেমেন্ট (ঐচ্ছিক)",
  "রাতপ্রতি ভাড়া (হোটেলের জন্য)", "রাতপ্রতি ভাড়া (ঐচ্ছিক, হোটেলের জন্য)", "বর্তমান মিটার রিডিং (শুধু বিদ্যুতের জন্য)",
].map(headerKey);
// Days money moved: never after today.
const MONEY_DATES = ["পরিশোধের তারিখ (YYYY-MM-DD)", "পরিশোধের তারিখ (হ্যাঁ হলে)", "তারিখ (YYYY-MM-DD)"].map(headerKey);
const OTHER_DATES = ["পরিশোধের শেষ তারিখ (YYYY-MM-DD)", "যোগদানের তারিখ (YYYY-MM-DD)", "শুরুর তারিখ (YYYY-MM-DD)"].map(headerKey);
const METHODS = ["পেমেন্ট মাধ্যম", "পেমেন্ট মাধ্যম (নগদ হলে)", "পেমেন্ট মাধ্যম (হ্যাঁ হলে)"].map(headerKey);
const MONTH = headerKey("মাস (YYYY-MM)");
const BILL_TYPE = headerKey("বিলের ধরন (গ্যাস/বিদ্যুৎ/পানি/অন্যান্য)");
const AMOUNT = headerKey("পরিমাণ");

const shown = (value: string | number | Date) => value instanceof Date ? value.toISOString().slice(0, 10) : String(value);

// "10,000", "৳ ১০,০০০" and "10000" are the same figure; anything else is not a figure.
export function readAmount(value: string | number | Date): number | null {
  if (value instanceof Date) return null;
  const amount = typeof value === "number" ? value : /^\d+(\.\d+)?$/.test(plainFigure(value)) ? Number(plainFigure(value)) : NaN;
  return Number.isFinite(amount) && amount >= 0 && amount <= MAX_MONEY_AMOUNT ? amount : null;
}
const plainFigure = (value: string) => toLatinDigits(value).replace(/৳|\/-|[\s,]/g, "");

// A date cell, "2027-05-31", or day first as it is written here, "31/05/2027".
export function readDay(value: string | number | Date): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const text = toLatinDigits(String(value)).trim();
  const local = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  const iso = local ? `${local[3]}-${local[2].padStart(2, "0")}-${local[1].padStart(2, "0")}` : text;
  return isValidTransactionDate(iso) ? new Date(iso) : null;
}

// Excel turns a typed "2027-05" into the date 1 May 2027.
export function readMonth(value: string | number | Date): string | null {
  const text = value instanceof Date ? value.toISOString().slice(0, 7) : toLatinDigits(String(value)).trim();
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(text) ? text : null;
}

function problemWith(row: RawRow, today: string): string | null {
  for (const [key, value] of Object.entries(row)) {
    if (value === null) continue;
    if (NUMBERS.includes(key)) {
      const amount = readAmount(value);
      if (amount === null) return `"${key}" ঘরে "${shown(value)}" লেখা আছে। শুধু সংখ্যা লিখুন, যেমন 10000`;
      row[key] = amount;
    } else if (MONEY_DATES.includes(key) || OTHER_DATES.includes(key)) {
      const day = readDay(value);
      if (!day) return `তারিখ "${shown(value)}" বোঝা যায়নি। এভাবে লিখুন: ${today}`;
      if (MONEY_DATES.includes(key) && day.toISOString().slice(0, 10) > today) return `তারিখ ${shown(day)} এখনো আসেনি`;
      row[key] = day;
    } else if (METHODS.includes(key)) {
      if (!parsePaymentMethod(shown(value))) return `টাকার মাধ্যম "${shown(value)}" বোঝা যায়নি। তালিকা থেকে বেছে নিন`;
    } else if (key === MONTH) {
      const month = readMonth(value);
      if (!month) return `মাস "${shown(value)}" বোঝা যায়নি। এভাবে লিখুন: ${today.slice(0, 7)}`;
      row[key] = month;
    }
  }
  if (BILL_TYPE in row && row[AMOUNT] != null) {
    const type = row[BILL_TYPE];
    if (type === null) return "বিলের ধরন লেখা নেই। তালিকা থেকে বেছে নিন";
    if (!isKnownUtilityType(shown(type)) && !isServiceTaxLabel(shown(type))) return `বিলের ধরন "${shown(type)}" বোঝা যায়নি। তালিকা থেকে বেছে নিন`;
  }
  return null;
}

// The rows that can be written, with their cells made plain, and why each of the others cannot.
export function checkRows(sheet: string, rows: RawRow[], today = dhakaTodayISO()): { rows: RawRow[]; errors: RowError[] } {
  const errors: RowError[] = [];
  const good = rows.filter((row) => {
    const message = problemWith(row, today);
    if (message) errors.push({ sheet, row: rowNumber(row), message });
    return !message;
  });
  return { rows: good, errors };
}
