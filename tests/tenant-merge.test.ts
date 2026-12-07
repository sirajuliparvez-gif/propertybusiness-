import assert from "node:assert/strict";
import test from "node:test";
import { baseTenantNameKey, mergeContactInfo, mergedTenantFields, sortMergeChoices } from "@/lib/tenant-merge";

test("both phone numbers are kept, and the same number only once", () => {
  assert.equal(mergeContactInfo("01720957557", "01915632697"), "01720957557, 01915632697");
  assert.equal(mergeContactInfo("01720957557", "+880 1720-957557"), "01720957557");
  assert.equal(mergeContactInfo("০১৭২০৯৫৭৫৫৭, 01915632697", "01915632697"), "০১৭২০৯৫৭৫৫৭, 01915632697");
  assert.equal(mergeContactInfo(null, "01915632697"), "01915632697");
  assert.equal(mergeContactInfo(null, "  "), null);
});

test("the kept record's details win; the other only fills blanks; notes from both stay", () => {
  const keep = { contactInfo: "01720957557", nidNumber: null, businessRegistrationNumber: "R-1", occupation: "", notes: "পুরোনো" };
  const remove = { contactInfo: "01915632697", nidNumber: "123", businessRegistrationNumber: "R-2", occupation: "সার্জিক্যাল", notes: "দ্বিতীয়" };
  assert.deepEqual(mergedTenantFields(keep, remove), {
    contactInfo: "01720957557, 01915632697",
    nidNumber: "123",
    businessRegistrationNumber: "R-1",
    occupation: "সার্জিক্যাল",
    notes: "পুরোনো\nদ্বিতীয়",
  });
});

test("a trailing (২) does not make a different name", () => {
  assert.equal(baseTenantNameKey("বাংলাদেশ মেডিক্যাল সাপ্লাই (২)"), baseTenantNameKey("বাংলাদেশ মেডিক্যাল সাপ্লাই"));
  assert.equal(baseTenantNameKey("Star Surgical (2)"), baseTenantNameKey("star surgical"));
});

test("the same name comes first, then the same market", () => {
  const choices = [
    { id: "other", name: "অন্য মার্কেট", contactInfo: null, units: ["১"], sameProperty: false },
    { id: "market", name: "আরেক দোকান", contactInfo: null, units: ["২"], sameProperty: true },
    { id: "twin", name: "বাংলাদেশ মেডিক্যাল সাপ্লাই (২)", contactInfo: null, units: ["৪০৮/এ"], sameProperty: true },
  ];
  assert.deepEqual(sortMergeChoices(choices, "বাংলাদেশ মেডিক্যাল সাপ্লাই").map((c) => c.id), ["twin", "market", "other"]);
});
