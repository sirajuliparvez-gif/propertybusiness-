// Grouped the way amounts are read in Bangladesh — lakh and crore: ৳20,51,076, not ৳2,051,076.
export function formatTaka(amount: number | string, maximumFractionDigits?: number): string {
  const n = typeof amount === "string" ? Number(amount) : amount;
  // Paisa is never rounded away unless the caller asks (777.50 must not read as 778),
  // and is always written with both digits.
  const paisa = Math.round(n * 100) % 100 !== 0;
  const digits = maximumFractionDigits ?? (paisa ? 2 : 0);
  // A loss reads "−৳800", not "৳-800".
  const text = Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: digits, minimumFractionDigits: paisa && digits >= 2 ? 2 : 0 });
  return (n < 0 && /[1-9]/.test(text) ? "−" : "") + "৳" + text;
}

// Short amounts for chart axes: ৳4.5 লাখ / ৳1.2 কোটি (৳4.5 lakh / ৳1.2 crore in English).
export function formatTakaShort(amount: number, locale = "en"): string {
  const bn = locale === "bn";
  const sign = amount < 0 ? "−" : "";
  const value = Math.abs(amount);
  const short = (n: number) => String(Math.round(n * 10) / 10);
  if (value >= 10_000_000) return `${sign}৳${short(value / 10_000_000)} ${bn ? "কোটি" : "crore"}`;
  if (value >= 100_000) return `${sign}৳${short(value / 100_000)} ${bn ? "লাখ" : "lakh"}`;
  if (value >= 1_000) return `${sign}৳${short(value / 1_000)} ${bn ? "হাজার" : "k"}`;
  return `${sign}৳${Math.round(value)}`;
}

// A fixed timeZone is required here, not optional — without one,
// toLocaleDateString uses whatever timezone the CODE HAPPENS TO BE RUNNING
// IN, which differs between the server (Vercel's functions run in UTC) and
// the client (the visitor's own browser, e.g. Asia/Dhaka, UTC+6). For any
// date whose stored instant falls in the ~6-hour gap between those two
// timezones' midnights, the same Date renders as two different calendar
// days server-side vs client-side — a text mismatch React's hydration
// flags (and, worse, silently discards the server-rendered page and
// re-renders the whole tree client-side to recover, which is real wasted
// work on every affected page, not just a console warning). Pinning both
// to the business's own timezone makes the output identical everywhere
// AND matches what "due on the 10th" actually means to someone in Dhaka.
export const BUSINESS_TIMEZONE = "Asia/Dhaka";

export function formatDate(date: Date | string, locale = "en"): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString(locale === "bn" ? "bn-BD-u-nu-latn" : "en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: BUSINESS_TIMEZONE,
  });
}

// "2026-08" -> "August 2026" — used by both the invoice page (server) and
// its month-select dropdown (client), so it lives in a plain module rather
// than being re-exported from either side's own file.
export function monthLabel(monthKey: string, locale = "en"): string {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(locale === "bn" ? "bn-BD-u-nu-latn" : "en-US", {
    month: "long",
    year: "numeric",
    timeZone: BUSINESS_TIMEZONE,
  });
}

export function shortMonthLabel(monthKey: string, locale = "en"): string {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(locale === "bn" ? "bn-BD-u-nu-latn" : "en-US", {
    month: "short",
    timeZone: BUSINESS_TIMEZONE,
  });
}
