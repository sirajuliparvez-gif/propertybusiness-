// The "Properties" message key that names each utility bill type.
const KEYS = {
  GAS: "utilityTypeGas",
  ELECTRICITY: "utilityTypeElectricity",
  WATER: "utilityTypeWater",
  WASTE: "utilityTypeWaste",
  SECURITY: "utilityTypeSecurity",
  SERVICE_TAX: "utilityTypeServiceTax",
  OTHER: "utilityTypeOther",
} as const;

export function utilityTypeLabelKey(type: string) {
  return KEYS[type as keyof typeof KEYS] ?? KEYS.OTHER;
}
