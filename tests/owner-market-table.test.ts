import assert from "node:assert/strict";
import test from "node:test";

import { ownerMarketLines } from "@/lib/owner-market-table";
import type { OwnerShop } from "@/lib/owner-shop-report";
import type { ShopReceipt } from "@/lib/rent-cash";

const shop = (key: string, unit: string, tenant: string | null, owed: Partial<OwnerShop> = {}): OwnerShop => ({
  key, unit, tenant, noRent: false, left: false, due: 0, settled: 0, remaining: 0, olderDue: 0, billDue: 0, received: 0, ...owed,
});
const receipt = (leaseId: string, unitLabel: string, money: Partial<ShopReceipt>): ShopReceipt => ({
  leaseId, unitLabel, tenantName: "x", propertyId: "m", propertyName: "M", days: [],
  current: 0, earlier: 0, earlierMonths: [], advance: 0, advanceMonths: [], bills: 0, billTypes: [], total: 0, ...money,
});

test("one line per shop: money that came in beside what is still owed; idle and vacant shops leave the table", () => {
  const table = ownerMarketLines([
    shop("a", "A-2", "রহিম", { remaining: 10000, olderDue: 16000 }),
    shop("b", "A-1", "করিম"),
    shop("c", "A-3", "জলিল"),
    shop("vacant:u", "A-4", null),
  ], [
    receipt("b", "A-1", { current: 12000, earlier: 24000, earlierMonths: ["2026-10", "2026-11"], bills: 500, billTypes: ["ELECTRICITY"], total: 36500 }),
    // Money from a lease the shop list missed still shows.
    receipt("z", "A-9", { advance: 5000, advanceMonths: ["2027-01"], total: 5000 }),
  ]);
  assert.deepEqual(table.lines.map((line) => [line.unit, line.received, line.owed]), [
    ["A-1", 36500, 0], ["A-2", 0, 26000], ["A-9", 5000, 0],
  ]);
  assert.deepEqual(table.vacant, ["A-4"]);
  assert.deepEqual(table.totals, { current: 12000, earlier: 24000, advance: 5000, bills: 500, received: 41500, owed: 26000 });
});
