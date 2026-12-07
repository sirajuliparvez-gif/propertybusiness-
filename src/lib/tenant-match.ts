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

// Tenants on record that fit what is being typed, best first, for the add-tenant form: part of the
// name (two letters or more) or part of the phone number (four digits or more) is enough.
export function searchTenants<T extends TenantCandidate>(candidates: T[], name: string, contact: string | null, limit = 5) {
  const nameKey = tenantNameKey(name);
  const digits = asciiDigits(contact ?? "").replace(/\D/g, "");
  const phone = phoneKey(contact);
  const nameRank = (candidate: T) => {
    if (nameKey.length < 2) return 0;
    const key = tenantNameKey(candidate.name);
    return key === nameKey ? 3 : key.startsWith(nameKey) ? 2 : key.includes(nameKey) ? 1 : 0;
  };
  const phoneRank = (candidate: T) => {
    if (digits.length < 4) return 0;
    if (phone !== null && phoneKey(candidate.contactInfo) === phone) return 4;
    return asciiDigits(candidate.contactInfo ?? "").replace(/\D/g, "").includes(digits) ? 2 : 0;
  };
  return candidates
    .map((candidate) => ({ candidate, rank: Math.max(nameRank(candidate), phoneRank(candidate)) }))
    .filter((row) => row.rank > 0)
    .sort((a, b) => b.rank - a.rank || a.candidate.name.localeCompare(b.candidate.name))
    .slice(0, limit)
    .map((row) => row.candidate);
}

// First day of the month after the given date: where a tenant who left on that date starts
// being charged in a new shop without paying for the same month twice.
export function nextMonthStartISO(dateISO: string) {
  const [year, month] = dateISO.slice(0, 7).split("-").map(Number);
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
}
