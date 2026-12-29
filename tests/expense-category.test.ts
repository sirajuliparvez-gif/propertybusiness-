import assert from "node:assert/strict";
import { test } from "node:test";
import bn from "../messages/bn.json";
import en from "../messages/en.json";
import { EXPENSE_CATEGORY_KEYS, expenseCategoryLabel, OWN_CATEGORY, readExpenseCategory } from "../src/lib/expense-category";
import { transactionLabel } from "../src/lib/transaction-type-labels";
import { officeBillSummary, officePaymentType } from "../src/lib/utility-office";

test("a listed kind of expense keeps its type, a name of one's own counts as other", () => {
  assert.deepEqual(readExpenseCategory("ELECTRICAL", null), { category: "ELECTRICAL", type: "MAINTENANCE_EXPENSE" });
  assert.deepEqual(readExpenseCategory("FOOD", "ignored"), { category: "FOOD", type: "OTHER" });
  assert.deepEqual(readExpenseCategory(OWN_CATEGORY, "  ইফতার   মাহফিল "), { category: "ইফতার মাহফিল", type: "OTHER" });
  assert.deepEqual(readExpenseCategory("ইফতার মাহফিল", null), { category: "ইফতার মাহফিল", type: "OTHER" });
});

test("no kind, an empty name and a very long name are refused", () => {
  assert.equal(readExpenseCategory(null, null), null);
  assert.equal(readExpenseCategory(OWN_CATEGORY, "   "), null);
  assert.equal(readExpenseCategory(OWN_CATEGORY, "x".repeat(41)), null);
});

test("every listed kind has a name in both languages", () => {
  for (const key of EXPENSE_CATEGORY_KEYS) {
    for (const messages of [bn, en]) assert.ok((messages.Properties as Record<string, string>)[`expenseCategory_${key}`], key);
  }
});

test("an entry is called by its own kind, an older one by its type", () => {
  const t = (key: string) => key;
  assert.equal(expenseCategoryLabel(t, "toString"), "toString");
  assert.equal(transactionLabel(t, { type: "OTHER", expenseCategory: "FOOD" }), "expenseCategory_FOOD");
  assert.equal(transactionLabel(t, { type: "OTHER", expenseCategory: null }), "expenseTypeOther");
  assert.equal(transactionLabel(t, { type: "UTILITY_BILL_PAID", expenseCategory: "WATER" }), "transactionTypeUtilityBillPaid · utilityTypeWater");
  assert.equal(transactionLabel(t, { type: "UTILITY_REIMBURSEMENT_FROM_TENANT", billType: "SERVICE_TAX" }), "utilityTypeServiceTax");
});

test("only tenants' money for a market's bill stays out of the expenses", () => {
  assert.equal(officePaymentType(true, "m1"), "UTILITY_BILL_PAID");
  assert.equal(officePaymentType(false, "m1"), "UTILITY_EXPENSE");
  assert.equal(officePaymentType(true, null), "UTILITY_EXPENSE");
});

test("bill money in hand is what tenants gave less what the office got, to the paisa", () => {
  const rows = officeBillSummary({
    collected: [{ propertyId: "m1", amount: 0.1 }, { propertyId: "m1", amount: 0.2 }],
    share: [{ propertyId: "m2", amount: 200 }],
    paid: [{ propertyId: "m1", amount: 0.3 }, { propertyId: "m2", amount: 500 }],
    ownCost: [{ propertyId: null, amount: 70 }],
  });
  assert.deepEqual(rows, [
    { propertyId: "m1", collected: 0.3, share: 0, paid: 0.3, ownCost: 0, inHand: 0 },
    { propertyId: "m2", collected: 0, share: 200, paid: 500, ownCost: 0, inHand: -300 },
    { propertyId: null, collected: 0, share: 0, paid: 0, ownCost: 70, inHand: 0 },
  ]);
});
