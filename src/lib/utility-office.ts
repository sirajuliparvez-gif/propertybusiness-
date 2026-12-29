import type { UtilityType } from "@/generated/prisma/enums";

// Paying the electricity, gas or water office. Most of these bills are paid with the money tenants
// give for their own bills, so they are no cost to the company (UTILITY_BILL_PAID); a bill the
// company bears itself is a cost (UTILITY_EXPENSE). The office's own bill is always a cost.
export const OFFICE_BILL_TYPES = ["ELECTRICITY", "GAS", "WATER", "WASTE", "SECURITY", "OTHER"] as const satisfies readonly UtilityType[];
export type OfficeBillType = (typeof OFFICE_BILL_TYPES)[number];
export const isOfficeBillType = (value: string | null | undefined): value is OfficeBillType =>
  (OFFICE_BILL_TYPES as readonly (string | null | undefined)[]).includes(value);

export const OFFICE_PAYMENT_TYPES = ["UTILITY_BILL_PAID", "UTILITY_EXPENSE"] as const;

export const officePaymentType = (tenantsMoney: boolean, propertyId: string | null) =>
  tenantsMoney && propertyId ? "UTILITY_BILL_PAID" as const : "UTILITY_EXPENSE" as const;

// Our part of a tenant's bill: a cost, but no money moves until the office's bill is paid, so
// wherever money itself is added up these entries are left out.
export const OUR_BILL_SHARE = { type: "UTILITY_EXPENSE" as const, method: null, utilityBillId: { not: null } };

type Row = { propertyId: string | null; amount: number };

// One month, market by market: what tenants gave for their bills, what of it went to the utility
// office, and what is still in hand (below zero when the office was paid before tenants paid).
// `share` is the part of the bills the company took on itself: a cost since then, but its money
// only goes out with the office's bill, so it is in hand until that is paid.
export function officeBillSummary({ collected, share, paid, ownCost }: { collected: Row[]; share: Row[]; paid: Row[]; ownCost: Row[] }) {
  const markets = new Map<string | null, { collected: number; share: number; paid: number; ownCost: number }>();
  const add = (rows: Row[], key: "collected" | "share" | "paid" | "ownCost") => {
    for (const row of rows) {
      const entry = markets.get(row.propertyId) ?? { collected: 0, share: 0, paid: 0, ownCost: 0 };
      entry[key] += Math.round(row.amount * 100);
      markets.set(row.propertyId, entry);
    }
  };
  add(collected, "collected");
  add(share, "share");
  add(paid, "paid");
  add(ownCost, "ownCost");
  return [...markets].map(([propertyId, sums]) => ({
    propertyId, collected: sums.collected / 100, share: sums.share / 100, paid: sums.paid / 100, ownCost: sums.ownCost / 100,
    inHand: (sums.collected + sums.share - sums.paid) / 100,
  }));
}
