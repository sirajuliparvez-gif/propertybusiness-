import assert from "node:assert/strict";
import test from "node:test";
import { dashboardFinancialBuckets } from "@/lib/dashboard-period";
import { isIncome } from "@/lib/finance-types";
import { parseServiceTaxRate, serviceTaxAmount, serviceTaxData, storedServiceTaxRate } from "@/lib/service-tax";

test("only a rate above 0 and up to 100, with at most two decimals, is accepted", () => {
  assert.deepEqual(parseServiceTaxRate("percent", "5"), { kind: "percent", value: 5 });
  assert.deepEqual(parseServiceTaxRate("percent", "7.5"), { kind: "percent", value: 7.5 });
  for (const bad of ["", "0", "-1", "101", "5%", "1.234", null]) assert.equal(parseServiceTaxRate("percent", bad), null);
});

test("a flat amount may be above 100 but must be real money", () => {
  assert.deepEqual(parseServiceTaxRate("flat", "1500.50"), { kind: "flat", value: 1500.5 });
  for (const bad of ["", "0", "-5", "1.234", "1e3", "1000000000", null]) assert.equal(parseServiceTaxRate("flat", bad), null);
  assert.equal(parseServiceTaxRate("both", "5"), null);
});

test("a percentage is that share of the rent, to whole paisa; a flat amount ignores the rent", () => {
  assert.equal(serviceTaxAmount(10000, { kind: "percent", value: 5 }), 500);
  assert.equal(serviceTaxAmount(9999, { kind: "percent", value: 7.5 }), 749.93);
  assert.equal(serviceTaxAmount(9999, { kind: "flat", value: 500 }), 500);
});

test("a lease remembers one kind only", () => {
  assert.deepEqual(serviceTaxData({ kind: "flat", value: 500 }), { serviceTaxPercent: null, serviceTaxFlatAmount: 500 });
  assert.deepEqual(serviceTaxData({ kind: "percent", value: 5 }), { serviceTaxPercent: 5, serviceTaxFlatAmount: null });
  assert.deepEqual(serviceTaxData(null), { serviceTaxPercent: null, serviceTaxFlatAmount: null });
  for (const rate of [{ kind: "flat", value: 500 }, { kind: "percent", value: 5 }, null] as const) {
    assert.deepEqual(storedServiceTaxRate(serviceTaxData(rate)), rate);
  }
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
