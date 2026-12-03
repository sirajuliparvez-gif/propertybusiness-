// The add-tenant form can let several units to one tenant at once. It posts one unitId,
// monthlyRentAmount, initialDownpaymentAmount and serviceChargeValue per unit, in the same order.
export function readNewLeaseUnits(formData: FormData) {
  const column = (key: string) => formData.getAll(key).map((value) => (typeof value === "string" ? value.trim() : ""));
  const ids = column("unitId");
  const rents = column("monthlyRentAmount");
  const advances = column("initialDownpaymentAmount");
  const charges = column("serviceChargeValue");
  if (!ids.length || ids.length > 50 || ids.some((id) => !id) || new Set(ids).size !== ids.length) return null;
  if (rents.length !== ids.length || rents.some((rent) => !rent)) return null;
  return ids.map((unitId, index) => ({
    unitId,
    monthlyRentAmount: rents[index],
    initialDownpaymentAmount: advances[index] || null,
    serviceChargeValue: charges[index] || null,
  }));
}
