import assert from "node:assert/strict";
import test from "node:test";
import { dashboardFinancialBuckets } from "@/lib/dashboard-period";
import { isIncome } from "@/lib/finance-types";
import { parseTaxPercent, serviceTaxAmount } from "@/lib/service-tax";

test("only a rate above 0 and up to 100, with at most two decimals, is accepted", () => {
  assert.equal(parseTaxPercent("5"), 5);
  assert.equal(parseTaxPercent("7.5"), 7.5);
  for (const bad of ["", "0", "-1", "101", "5%", "1.234", null]) assert.equal(parseTaxPercent(bad), null);
});

test("the tax is that share of the rent, to whole paisa", () => {
  assert.equal(serviceTaxAmount(10000, 5), 500);
  assert.equal(serviceTaxAmount(9999, 7.5), 749.93);
});

test("service tax counts as income; a plain utility reimbursement does not", () => {
  assert.equal(isIncome("UTILITY_REIMBURSEMENT_FROM_TENANT", "SERVICE_TAX"), true);
  assert.equal(isIncome("UTILITY_REIMBURSEMENT_FROM_TENANT", "ELECTRICITY"), false);
  assert.equal(isIncome("UTILITY_REIMBURSEMENT_FROM_TENANT", undefined), false);
  assert.equal(isIncome("RENT_RECEIVED_FROM_TENANT", null), true);
  const date = new Date("2026-12-03");
  const buckets = dashboardFinancialBuckets([
    { date, type: "UTILITY_REIMBURSEMENT_FROM_TENANT", amount: 500, billType: "SERVICE_TAX" },
    { date, type: "UTILITY_REIMBURSEMENT_FROM_TENANT", amount: 720, billType: "ELECTRICITY" },
  ], ["2026-12"]);
  assert.equal(buckets[0].income, 500);
});
