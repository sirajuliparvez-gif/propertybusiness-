import assert from "node:assert/strict";
import { test } from "node:test";
import { tenantUtilityArrearsWhere } from "@/lib/tenant-utility-arrears";

const lease = { id: "l1", unitId: "u1", startDate: new Date("2026-10-01"), status: "VACATED", movedOutAt: null, endDate: null };

test("someone who left on an unknown day is not asked for bills that carry no tenant", () => {
  assert.deepEqual(tenantUtilityArrearsWhere(lease, "2027-01").OR, [{ tenantLeaseId: "l1" }]);
});

test("a tenant still there, or gone on a known day, is asked for them by date", () => {
  const both = [{ tenantLeaseId: "l1" }, { tenantLeaseId: null }];
  assert.deepEqual(tenantUtilityArrearsWhere({ ...lease, status: "ACTIVE" }, "2027-01").OR, both);
  const left = tenantUtilityArrearsWhere({ ...lease, movedOutAt: new Date("2026-12-10") }, "2027-01");
  assert.deepEqual([left.OR, left.dueDate], [both, { gte: new Date("2026-10-01"), lte: new Date("2026-12-10") }]);
});
