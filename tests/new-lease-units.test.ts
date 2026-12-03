import assert from "node:assert/strict";
import test from "node:test";
import { readNewLeaseUnits } from "@/lib/new-lease-units";

const form = (entries: [string, string][]) => {
  const data = new FormData();
  for (const [key, value] of entries) data.append(key, value);
  return data;
};

test("each unit keeps its own rent, advance and service charge", () => {
  assert.deepEqual(readNewLeaseUnits(form([
    ["unitId", "a"], ["monthlyRentAmount", "9600"], ["initialDownpaymentAmount", ""], ["serviceChargeValue", "200"],
    ["unitId", "b"], ["monthlyRentAmount", "6500"], ["initialDownpaymentAmount", "10000"], ["serviceChargeValue", "100"],
  ])), [
    { unitId: "a", monthlyRentAmount: "9600", initialDownpaymentAmount: null, serviceChargeValue: "200" },
    { unitId: "b", monthlyRentAmount: "6500", initialDownpaymentAmount: "10000", serviceChargeValue: "100" },
  ]);
});

test("no unit, a repeated unit or a missing rent rejects the whole form", () => {
  assert.equal(readNewLeaseUnits(form([])), null);
  assert.equal(readNewLeaseUnits(form([["unitId", "a"], ["unitId", "a"], ["monthlyRentAmount", "1"], ["monthlyRentAmount", "1"]])), null);
  assert.equal(readNewLeaseUnits(form([["unitId", "a"], ["unitId", "b"], ["monthlyRentAmount", "1"]])), null);
  assert.equal(readNewLeaseUnits(form([["unitId", "a"], ["monthlyRentAmount", " "]])), null);
});
