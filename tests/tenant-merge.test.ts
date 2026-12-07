import assert from "node:assert/strict";
import test from "node:test";
import { baseTenantNameKey, inSameMarket, mergeContactInfo, mergedTenantFields, sortMergeChoices } from "@/lib/tenant-merge";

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
    { id: "market", name: "আরেক দোকান", contactInfo: null, units: ["২"] },
    { id: "twin", name: "বাংলাদেশ মেডিক্যাল সাপ্লাই (২)", contactInfo: null, units: ["৪০৮/এ"] },
  ];
  assert.deepEqual(sortMergeChoices(choices, "বাংলাদেশ মেডিক্যাল সাপ্লাই").map((c) => c.id), ["twin", "market"]);
});

test("only names in the same market can be joined", () => {
  assert.equal(inSameMarket(["market-3"], ["market-3"]), true);
  assert.equal(inSameMarket(["market-3", "market-1"], ["market-3"]), true);
  assert.equal(inSameMarket(["market-3"], ["market-1"]), false);
  assert.equal(inSameMarket(["market-3"], ["market-3", "market-1"]), false);
  assert.equal(inSameMarket(["market-3"], []), false);
});
