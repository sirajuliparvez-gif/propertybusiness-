import assert from "node:assert/strict";
import test from "node:test";
import { findSimilarTenants, nextMonthStartISO, phoneKey, searchTenants, tenantNameKey } from "@/lib/tenant-match";

const tenants = [
  { id: "a", name: "আরাফাত সার্জিক্যাল", contactInfo: "01822681144" },
  { id: "b", name: "মেডি পয়েন্ট", contactInfo: "+880 1729-880833" },
  { id: "c", name: "Medi Heart", contactInfo: null },
];

test("the same name with other spacing or case matches", () => {
  assert.deepEqual(findSimilarTenants(tenants, "  আরাফাত  সার্জিক্যাল ", null).map((t) => t.id), ["a"]);
  assert.deepEqual(findSimilarTenants(tenants, "medi heart", null).map((t) => t.id), ["c"]);
});

test("the same phone in Bengali digits or with +88 matches", () => {
  assert.deepEqual(findSimilarTenants(tenants, "নতুন নাম", "০১৮২২৬৮১১৪৪").map((t) => t.id), ["a"]);
  assert.deepEqual(findSimilarTenants(tenants, "নতুন নাম", "01729880833").map((t) => t.id), ["b"]);
});

test("a different person does not match, and missing phones never match each other", () => {
  assert.deepEqual(findSimilarTenants(tenants, "দারুসশিফা সার্জিক্যাল", null), []);
  assert.equal(phoneKey(""), null);
  assert.equal(phoneKey("123"), null);
  assert.equal(tenantNameKey("A.B. Traders"), tenantNameKey("ab traders"));
});

test("the next month starts the day after the last charged month", () => {
  assert.equal(nextMonthStartISO("2026-10-31"), "2026-11-01");
  assert.equal(nextMonthStartISO("2026-10-05"), "2026-11-01");
  assert.equal(nextMonthStartISO("2026-12-15"), "2027-01-01");
});

test("search finds a tenant by part of the name or the phone, best match first", () => {
  assert.deepEqual(searchTenants(tenants, "মেডি", null).map((t) => t.id), ["b"]);
  assert.deepEqual(searchTenants(tenants, "medi", null).map((t) => t.id), ["c"]);
  assert.deepEqual(searchTenants(tenants, "", "১৭২৯").map((t) => t.id), ["b"]);
  assert.deepEqual(searchTenants(tenants, "আরাফাত", "01729880833").map((t) => t.id), ["b", "a"]);
});

test("search waits for two letters or four digits", () => {
  assert.deepEqual(searchTenants(tenants, "ম", null), []);
  assert.deepEqual(searchTenants(tenants, "", "017"), []);
});
