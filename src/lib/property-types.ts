import { Building2, Store, BedDouble, Home, Briefcase, ShoppingBag } from "lucide-react";

// Plain data + pure functions only — no "use client" directive — so this can
// be imported from both Server Components (e.g. the property detail page)
// and Client Components (forms, pickers). A client-only module's exports
// can't be called as plain functions from server code, only rendered as
// components, so these helpers must not live inside property-type-picker.tsx.

export const PROPERTY_TYPE_KEYS = [
  "apartment",
  "market",
  "hotel",
  "house",
  "office",
  "shop",
] as const;

export type PropertyTypeKey = (typeof PROPERTY_TYPE_KEYS)[number];

// The `type` column stores a translated label (not a stable key), so this
// checks against both locales' "hotel" label directly rather than needing
// the current UI locale to match whatever locale the property was created in.
const TYPE_LABELS: Record<PropertyTypeKey, string[]> = {
  apartment: ["আপার্টমেন্ট", "Apartment"],
  market: ["মার্কেট", "Market"],
  hotel: ["হোটেল", "Hotel"],
  house: ["বাড়ি", "House"],
  office: ["অফিস স্পেস", "Office Space"],
  shop: ["দোকান", "Shop"],
};

export function propertyTypeKey(type: string | null | undefined): PropertyTypeKey | undefined {
  const label = type?.trim().normalize("NFC");
  return label ? PROPERTY_TYPE_KEYS.find((key) => TYPE_LABELS[key].some((known) => known.normalize("NFC") === label)) : undefined;
}

export function isHotelType(type: string | null | undefined) {
  return propertyTypeKey(type) === "hotel";
}

// The type in the language being read now, whichever one it was saved in.
export function propertyTypeLabel(t: (key: string) => string, type: string | null | undefined) {
  const key = propertyTypeKey(type);
  return key ? t(`typeOption_${key}`) : type;
}

export const TYPE_ICONS: Record<PropertyTypeKey, typeof Building2> = {
  apartment: Building2,
  market: Store,
  hotel: BedDouble,
  house: Home,
  office: Briefcase,
  shop: ShoppingBag,
};

export function getTypeIcon(type: string | null | undefined) {
  const key = propertyTypeKey(type);
  return key ? TYPE_ICONS[key] : Building2;
}
