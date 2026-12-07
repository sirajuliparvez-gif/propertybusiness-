import { phoneKey, tenantNameKey } from "@/lib/tenant-match";

// Joining two tenant records that are really one shop (e.g. "X" and "X (২)" holding two units):
// every unit, payment and document follows the leases, so only the tenant row itself is merged.

// Both records' phone numbers, kept once each — a merge never loses a number.
export function mergeContactInfo(keep: string | null, remove: string | null) {
  const parts = [keep, remove]
    .flatMap((value) => (value ?? "").split(/[,;\n]+/))
    .map((part) => part.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const kept = parts.filter((part) => {
    const key = phoneKey(part) ?? part.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return kept.length ? kept.join(", ") : null;
}

type TenantFields = {
  contactInfo: string | null;
  nidNumber: string | null;
  businessRegistrationNumber: string | null;
  occupation: string | null;
  notes: string | null;
};

// What the kept record looks like after the merge: its own details win, the other record
// only fills what is blank, and notes from both are kept.
export function mergedTenantFields(keep: TenantFields, remove: TenantFields): TenantFields {
  const blank = (value: string | null) => (value?.trim() ? value : null);
  const notes = [blank(keep.notes), blank(remove.notes)].filter((note): note is string => note !== null);
  return {
    contactInfo: mergeContactInfo(keep.contactInfo, remove.contactInfo),
    nidNumber: blank(keep.nidNumber) ?? blank(remove.nidNumber),
    businessRegistrationNumber: blank(keep.businessRegistrationNumber) ?? blank(remove.businessRegistrationNumber),
    occupation: blank(keep.occupation) ?? blank(remove.occupation),
    notes: notes.length ? [...new Set(notes)].join("\n") : null,
  };
}

// The name without a trailing "(২)" / "(2)" — how a second record for the same shop is usually typed.
export function baseTenantNameKey(name: string) {
  return tenantNameKey(name.replace(/\s*\(\s*[০-৯0-9]+\s*\)\s*$/, ""));
}

export type MergeChoice = { id: string; name: string; contactInfo: string | null; units: string[] };

// Only records from the same market can be joined: every unit of the removed name must be
// in a market where the kept name also rents.
export function inSameMarket(keepPropertyIds: string[], removePropertyIds: string[]) {
  const keep = new Set(keepPropertyIds);
  return removePropertyIds.length > 0 && removePropertyIds.every((id) => keep.has(id));
}

// Records the person most likely means first: the same name (ignoring "(২)"), then by name.
export function sortMergeChoices<T extends MergeChoice>(choices: T[], name: string) {
  const key = baseTenantNameKey(name);
  const rank = (choice: T) => (baseTenantNameKey(choice.name) === key ? 0 : 1);
  return [...choices].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "bn"));
}
