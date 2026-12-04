import assert from "node:assert/strict";
import test from "node:test";

import { summarizeOwnerReport, type OwnerReportRow } from "@/lib/owner-report";

const row = (type: string, amount: number, day: string, extra: Partial<OwnerReportRow> = {}): OwnerReportRow =>
  ({ type, amount, date: new Date(day), propertyId: "m1", propertyName: "মার্কেট ১", billType: null, ...extra });

test("profit is income less expense, and money held or taken by the owner is left out", () => {
  const report = summarizeOwnerReport([
    row("RENT_RECEIVED_FROM_TENANT", 1000.5, "2026-11-05"),
    row("UTILITY_REIMBURSEMENT_FROM_TENANT", 50, "2026-11-05", { billType: "SERVICE_TAX" }),
    row("UTILITY_REIMBURSEMENT_FROM_TENANT", 300, "2026-11-05", { billType: "ELECTRICITY" }),
    row("DOWNPAYMENT_RECEIVED_FROM_TENANT", 5000, "2026-11-06"),
    row("RENT_PAID_TO_OWNER", 400, "2026-11-07"),
    row("OTHER", 100, "2026-11-08", { propertyId: null, propertyName: null }),
    row("OWNER_WITHDRAWAL", 200, "2026-11-09", { propertyId: null, propertyName: null }),
    row("RENT_RECEIVED_FROM_TENANT", 700, "2026-10-05"),
  ], ["2026-10", "2026-11"]);

  assert.deepEqual([report.incomeTotal, report.expenseTotal, report.profit], [1050.5, 500, 550.5]);
  assert.deepEqual([report.income.rent, report.income.serviceCharge], [1000.5, 50]);
  assert.deepEqual([report.outside.billPaidBack, report.outside.advanceReceived, report.outside.withdrawal], [300, 5000, 200]);
  assert.deepEqual(report.markets.map((m) => [m.id, m.profit]), [["m1", 650.5], [null, -100]]);
  assert.deepEqual(report.trend.map((p) => p.profit), [700, 550.5]);
});

test("money is counted in the Bangladesh month it moved in", () => {
  // 31 October 20:00 UTC is already 1 November in Dhaka.
  const report = summarizeOwnerReport([row("RENT_RECEIVED_FROM_TENANT", 10, "2026-10-31T20:00:00Z")], ["2026-10", "2026-11"]);
  assert.deepEqual(report.trend.map((p) => p.income), [0, 10]);
});
