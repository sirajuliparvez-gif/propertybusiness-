// Bengali digits (০-৯) to English ones, so ৫০০ and 500 mean the same to every form.
export function toLatinDigits(value: string): string {
  return value.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6));
}

// What a number box keeps while someone types: digits, one decimal point and a leading minus.
// Commas and spaces people type for thousands ("১,০০,০০০") are dropped; anything else too.
export function toLatinNumber(value: string): string {
  const latin = toLatinDigits(value).replace(/[^\d.-]/g, "")
  const negative = latin.startsWith("-");
  const [whole, ...rest] = latin.replace(/-/g, "").split(".");
  return (negative ? "-" : "") + whole + (rest.length ? "." + rest.join("") : "");
}
