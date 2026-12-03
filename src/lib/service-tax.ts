// Service tax is a percentage of the month's rent (without service charge or utility bills).
export function parseTaxPercent(value: unknown) {
  if (typeof value !== "string" || !/^\d{1,3}(\.\d{1,2})?$/.test(value.trim())) return null;
  const percent = Number(value);
  return percent > 0 && percent <= 100 ? percent : null;
}

// Rounded to whole paisa, so it can always be paid off exactly.
export function serviceTaxAmount(rent: number, percent: number) {
  return Math.round(rent * percent) / 100;
}
