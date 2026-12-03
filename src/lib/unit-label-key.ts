// A unit's number or name, compared the way a person would: "৪০৮" and "408", "A 1" and "a1"
// are the same unit, so adding one that already exists in the property is caught.
export const MAX_UNIT_LABEL_LENGTH = 40;

const BENGALI_DIGITS = "০১২৩৪৫৬৭৮৯";

export function normalizeUnitLabel(label: string): string {
  return label.replace(/\s+/g, " ").trim();
}

export function unitLabelKey(label: string): string {
  return normalizeUnitLabel(label)
    .replace(/[০-৯]/g, (digit) => String(BENGALI_DIGITS.indexOf(digit)))
    .replace(/\s+/g, "")
    .toLowerCase();
}

// Orders unit numbers the way they are counted, not letter by letter: ১, ২, ৩ … ৯-১০-১১, ১২-১৩
// (a plain sort put "১২" right after "১"). Bengali and English digits sort together.
const labelCollator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export function compareUnitLabels(a: string, b: string): number {
  return labelCollator.compare(unitLabelKey(a), unitLabelKey(b)) || a.localeCompare(b);
}

// A copy of `items` in unit-number order; items of the same unit keep their order.
export function sortByUnitLabel<T>(items: T[], label: (item: T) => string): T[] {
  return [...items].sort((a, b) => compareUnitLabels(label(a), label(b)));
}

// A number that names several shops at once, like "১২-১৩" or "9, 10". Only these have anything
// to split; "০৮/এ" is one shop with a letter.
export function isCombinedUnitLabel(label: string) {
  return /[^\s]\s*[-–—,+&]\s*[^\s]/.test(label);
}
