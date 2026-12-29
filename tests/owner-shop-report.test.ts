import assert from "node:assert/strict";
import test from "node:test";

import { buildOwnerShopReport, type OwnerShopTransaction, type OwnerUnit } from "@/lib/owner-shop-report";

const unit = (id: string, label: string, leases: OwnerUnit["leases"] = [], canBeVacant = true): OwnerUnit =>
  ({ id, label, propertyId: "m1", propertyName: "মার্কেট ১", canBeVacant, leases });
const tx = (type: string, amount: number, extra: Partial<OwnerShopTransaction> = {}): OwnerShopTransaction =>
  ({ type, amount, date: new Date("2026-11-05"), propertyId: "m1", unitId: null, leaseId: null, billType: null, detail: "", ...extra });

test("every shop is listed, empty and departed ones too, and the market adds up", () => {
  const [market, office] = buildOwnerShopReport({
    month: "2026-11",
    units: [
      unit("u1", "1", [{ id: "now", tenantName: "ক", left: false }]),
      unit("u2", "2", [{ id: "gone", tenantName: "খ", left: true }]),
      unit("u10", "10"),
      unit("room", "R", [], false),
    ],
    rentRows: [{ id: "now", tenantName: "ক", propertyId: "m1", propertyName: "মার্কেট ১", unitLabel: "1", due: 1000, settled: 600, remaining: 400 }],
    olderDue: new Map([["gone", 250], ["now", 0]]),
    bills: [{ leaseId: null, unitId: "u1", remaining: 90.5 }, { leaseId: "now", unitId: "u1", remaining: 0 }],
    transactions: [
      tx("RENT_RECEIVED_FROM_TENANT", 600, { leaseId: "now" }),
      tx("RENT_RECEIVED_FROM_TENANT", 100, { leaseId: "gone" }),
      tx("GUEST_STAY_PAYMENT_RECEIVED", 300, { unitId: "room" }),
      tx("DOWNPAYMENT_RECEIVED_FROM_TENANT", 5000, { leaseId: "now" }),
      tx("MAINTENANCE_EXPENSE", 50),
      tx("OTHER", 20, { propertyId: null }),
      tx("RENT_RECEIVED_FROM_TENANT", 999, { leaseId: "now", date: new Date("2026-10-05") }),
    ],
  });

  assert.deepEqual(market.shops.map((s) => [s.unit, s.tenant, s.noRent, s.received, s.olderDue, s.billDue]), [
    ["1", "ক", false, 600, 0, 90.5],
    ["2", "খ", true, 100, 250, 0],
    ["2", null, true, 0, 0, 0],
    ["10", null, true, 0, 0, 0],
  ]);
  assert.deepEqual([market.otherIncome, market.income, market.expense, market.profit], [300, 1000, 50, 950]);
  assert.deepEqual([office.id, office.shops.length, office.profit], [null, 0, -20]);
});

test("a market with no shop yet keeps its own name and its place in the order", () => {
  const report = buildOwnerShopReport({
    month: "2026-11", units: [unit("u1", "1")], rentRows: [], olderDue: new Map(), bills: [],
    transactions: [
      tx("OTHER", 20, { propertyId: null }),
      tx("RENT_PAID_TO_OWNER", 70, { propertyId: "m10", propertyName: "মার্কেট ১০" }),
      tx("RENT_PAID_TO_OWNER", 50, { propertyId: "m2", propertyName: "মার্কেট ২" }),
    ],
  });
  assert.deepEqual(report.map((market) => market.name), ["মার্কেট ১", "মার্কেট ২", "মার্কেট ১০", null]);
});
