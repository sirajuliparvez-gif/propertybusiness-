import type { OwnerShop } from "@/lib/owner-shop-report";
import type { ShopReceipt } from "@/lib/rent-cash";
import { sortByUnitLabel } from "@/lib/unit-label-key";

// One line per shop in a market for the owner report: what came in this month (and what it
// paid) beside what is still owed, so the reader needs only one table per market.
export type OwnerMarketLine = {
  key: string;
  unit: string;
  tenant: string;
  left: boolean;
  current: number;
  earlier: number;
  earlierMonths: string[];
  advance: number;
  advanceMonths: string[];
  bills: number;
  billTypes: string[];
  received: number;
  // Still owed today: this month's rent, older rent and unpaid bills of the month.
  owed: number;
  owedRent: number;
  owedOlder: number;
  owedBills: number;
};

const cents = (...amounts: number[]) => amounts.reduce((sum, amount) => sum + Math.round(amount * 100), 0) / 100;

export function ownerMarketLines(shops: OwnerShop[], receipts: ShopReceipt[]) {
  const byLease = new Map(receipts.map((receipt) => [receipt.leaseId, receipt]));
  const lines: OwnerMarketLine[] = [];
  const vacant: string[] = [];
  for (const shop of shops) {
    if (shop.tenant == null) {
      vacant.push(shop.unit);
      continue;
    }
    const receipt = byLease.get(shop.key);
    byLease.delete(shop.key);
    const owed = cents(shop.remaining, shop.olderDue, shop.billDue);
    // Nothing came in and nothing is owed: nothing to read on this line.
    if (!receipt && owed === 0) continue;
    lines.push({
      key: shop.key, unit: shop.unit, tenant: shop.tenant, left: shop.left,
      current: receipt?.current ?? 0, earlier: receipt?.earlier ?? 0, earlierMonths: receipt?.earlierMonths ?? [],
      advance: receipt?.advance ?? 0, advanceMonths: receipt?.advanceMonths ?? [],
      bills: receipt?.bills ?? 0, billTypes: receipt?.billTypes ?? [], received: receipt?.total ?? 0,
      owed, owedRent: shop.remaining, owedOlder: shop.olderDue, owedBills: shop.billDue,
    });
  }
  // Money from a lease the shop list does not know (it should not happen, but it must not vanish).
  for (const receipt of byLease.values()) {
    lines.push({
      key: receipt.leaseId, unit: receipt.unitLabel, tenant: receipt.tenantName, left: false,
      current: receipt.current, earlier: receipt.earlier, earlierMonths: receipt.earlierMonths,
      advance: receipt.advance, advanceMonths: receipt.advanceMonths, bills: receipt.bills, billTypes: receipt.billTypes,
      received: receipt.total, owed: 0, owedRent: 0, owedOlder: 0, owedBills: 0,
    });
  }
  const sorted = sortByUnitLabel(lines, (line) => line.unit);
  const sum = (field: "current" | "earlier" | "advance" | "bills" | "received" | "owed") => cents(...sorted.map((line) => line[field]));
  return {
    lines: sorted,
    vacant: sortByUnitLabel(vacant, (unit) => unit),
    totals: { current: sum("current"), earlier: sum("earlier"), advance: sum("advance"), bills: sum("bills"), received: sum("received"), owed: sum("owed") },
  };
}
