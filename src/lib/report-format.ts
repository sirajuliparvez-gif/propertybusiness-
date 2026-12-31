import { BUSINESS_TIMEZONE } from "@/lib/format";

// Printed reports for the owner: numbers in the reader's own digits, without a sign on every figure.

export const reportDigits = (text: string, locale: string) =>
  locale === "bn" ? text.replace(/[0-9]/g, (digit) => "০১২৩৪৫৬৭৮৯"[Number(digit)]) : text;

// "৩১ ডিসেম্বর ২০২৬": the month in full.
export function reportDate(date: Date, locale: string) {
  const parts = new Intl.DateTimeFormat(locale === "bn" ? "bn-BD-u-nu-latn" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: BUSINESS_TIMEZONE }).formatToParts(date);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "";
  return reportDigits(`${part("day")} ${part("month")} ${part("year")}`, locale);
}

// 1,41,004; paisa only where there is some.
export function reportAmount(amount: number, locale: string) {
  const digits = Math.round(amount * 100) % 100 === 0 ? 0 : 2;
  return reportDigits(Math.abs(amount).toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits }), locale);
}

// "ডিসেম্বর"; the year is added only when it is not the report's own.
export function reportMonthName(month: string, locale: string, ownYear = month.slice(0, 4)) {
  const [year, number] = month.split("-").map(Number);
  const name = new Date(Date.UTC(year, number - 1, 15)).toLocaleDateString(locale === "bn" ? "bn-BD" : "en-US", { month: "long", timeZone: "UTC" });
  return month.startsWith(ownYear) ? name : `${name} ${reportDigits(String(year), locale)}`;
}
