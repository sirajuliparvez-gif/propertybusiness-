// Finds tenants already on record that look like the "new" tenant being typed in, so the same
// person (often a shop moving to another market) is not saved twice under two records.

const BENGALI_DIGITS = "০১২৩৪৫৬৭৮৯";

function asciiDigits(value: string) {
  return value.replace(/[০-৯]/g, (d) => String(BENGALI_DIGITS.indexOf(d)));
}

// Case, spacing and punctuation differences do not make a different name.
export function tenantNameKey(name: string) {
  return asciiDigits(name)
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\s.,'"()\-–_/]+/g, "");
}

// The last 10 digits of a Bangladeshi mobile number, ignoring +88, spaces and Bengali digits.
// Shorter strings (no real number) give null so they never match each other.
export function phoneKey(contact: string | null | undefined) {
  const digits = asciiDigits(contact ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : null;
}

export type TenantCandidate = { id: string; name: string; contactInfo: string | null };

export function findSimilarTenants<T extends TenantCandidate>(candidates: T[], name: string, contact: string | null) {
  const nameKey = tenantNameKey(name);
  const phone = phoneKey(contact);
  return candidates.filter(
    (candidate) => (nameKey !== "" && tenantNameKey(candidate.name) === nameKey) || (phone !== null && phoneKey(candidate.contactInfo) === phone)
  );
}

// First day of the month after the given date: where a tenant who left on that date starts
// being charged in a new shop without paying for the same month twice.
export function nextMonthStartISO(dateISO: string) {
  const [year, month] = dateISO.slice(0, 7).split("-").map(Number);
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
}
