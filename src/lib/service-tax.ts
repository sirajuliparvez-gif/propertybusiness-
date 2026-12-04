// The monthly charge billed on its own, called "service charge" on screen ("service tax" in code and
// in the database). It is a percentage of the month's rent (without the rent add-on or utility
// bills) or a flat amount.
export type ServiceTaxKind = "percent" | "flat";
export type ServiceTaxRate = { kind: ServiceTaxKind; value: number };

// A percentage above 0 and up to 100, or an amount above 0; at most two decimals either way.
export function parseServiceTaxRate(kind: unknown, value: unknown): ServiceTaxRate | null {
  if ((kind !== "percent" && kind !== "flat") || typeof value !== "string") return null;
  const pattern = kind === "percent" ? /^\d{1,3}(\.\d{1,2})?$/ : /^\d{1,9}(\.\d{1,2})?$/;
  if (!pattern.test(value.trim())) return null;
  const number = Number(value);
  return number > 0 && (kind === "flat" || number <= 100) ? { kind, value: number } : null;
}

// Rounded to whole paisa, so it can always be paid off exactly.
export function serviceTaxAmount(rent: number, rate: ServiceTaxRate) {
  return rate.kind === "flat" ? rate.value : Math.round(rent * rate.value) / 100;
}

type Stored = { serviceTaxPercent: { toString(): string } | null; serviceTaxFlatAmount: { toString(): string } | null };

// What a lease has remembered.
export function storedServiceTaxRate(lease: Stored): ServiceTaxRate | null {
  if (lease.serviceTaxFlatAmount != null) return { kind: "flat", value: Number(lease.serviceTaxFlatAmount) };
  return lease.serviceTaxPercent != null ? { kind: "percent", value: Number(lease.serviceTaxPercent) } : null;
}

// What to write on a lease: the chosen kind is set and the other cleared.
export function serviceTaxData(rate: ServiceTaxRate | null) {
  return {
    serviceTaxPercent: rate?.kind === "percent" ? rate.value : null,
    serviceTaxFlatAmount: rate?.kind === "flat" ? rate.value : null,
  };
}
