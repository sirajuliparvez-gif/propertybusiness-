import assert from "node:assert/strict";
import test from "node:test";
import { dashboardLedgerTotals, dashboardRentCollection, dashboardRentDueRows, groupRentDueRows, departedLeaseDue, departedRentDue, formerStaffDueRows, rentArrearsCount, type DashboardLease, type DepartedLease } from "@/lib/dashboard-ledger";
import { buildRentArrearsReport, type ArrearsLease } from "@/lib/rent-arrears-report";

const lease = (overrides: Partial<DashboardLease> = {}): DashboardLease => ({
  id: "lease", propertyId: "property", tenantName: "Tenant", propertyName: "Property", unitLabel: "1",
  startDate: new Date(2026, 8, 1), monthlyRentAmount: 1000,
  serviceChargeType: "FLAT", serviceChargeValue: 50, rentRates: [], payments: [], ...overrides,
});

test("dashboard collection keeps recorded snapshots after rent changes and counts partial balances separately", () => {
  const result = dashboardRentCollection([
    lease({ payments: [{ id: "p", month: "2026-09", dueAmount: 900, paidAmount: 600, status: "PARTIAL", dueDate: new Date(2026, 8, 10), paidAt: null }] }),
    lease({ id: "other", payments: [{ id: "q", month: "2026-09", dueAmount: 100, paidAmount: 200, status: "PAID", dueDate: new Date(2026, 8, 10), paidAt: null }] }),
  ], "2026-09", new Date(2026, 10, 4));
  assert.equal(result.totalDue, 1000);
  assert.equal(result.totalCollected, 800);
  assert.equal(result.totalRemaining, 300);
  assert.equal(result.collectionRate, 80);
  assert.equal(result.payments[0].pastDueAmount, 300);
});

test("dashboard collection preserves the cutover and excludes leases that have not started", () => {
  assert.equal(dashboardRentCollection([lease()], "2026-09").payments.length, 0);
  const result = dashboardRentCollection([
    lease(), lease({ id: "future", startDate: new Date(2026, 11, 1) }),
  ], "2026-10", new Date(2026, 10, 4));
  assert.equal(result.payments.length, 1);
  assert.equal(result.totalDue, 1050);
  assert.equal(result.totalRemaining, 1050);
});

test("dashboard ledger totals retain historical rent rates and salary snapshots", () => {
  const result = dashboardLedgerTotals([
    lease({ rentRates: [
      { effectiveMonth: "2026-10", monthlyRentAmount: 1200, serviceChargeType: "PERCENTAGE", serviceChargeValue: 10 },
      { effectiveMonth: "2026-11", monthlyRentAmount: 2000, serviceChargeType: null, serviceChargeValue: null },
    ] }),
  ], [{ joinedAt: new Date(2026, 9, 1), salaryAmount: 2000, payments: [
    { id: "salary", month: "2026-10", dueAmount: 1000, paidAmount: 600, status: "PARTIAL", dueDate: new Date(2026, 9, 15), paidAt: null },
  ] }], new Date(2026, 10, 4));
  assert.equal(result.totalOverdueRent, 3320);
  assert.equal(result.totalOverduePayroll, 2400);
});

test("salary owed to staff who left stays in the totals and stops growing after they leave", () => {
  const now = new Date(2026, 11, 20);
  const former = {
    id: "e", name: "Guard", propertyId: null, propertyName: null,
    joinedAt: new Date(2026, 9, 1), salaryAmount: 5000, leftOn: new Date(2026, 10, 12),
    payments: [{ id: "s", month: "2026-10", dueAmount: 5000, paidAmount: 2000, status: "PARTIAL" as const, dueDate: new Date(2026, 9, 15), paidAt: null }],
  };
  const totals = dashboardLedgerTotals([], [former], now);
  assert.equal(totals.totalOverduePayroll, 8000);
  assert.equal(totals.totalPastDuePayroll, 8000);
  assert.deepEqual(formerStaffDueRows([former], now).map(({ month, amount }) => [month, amount]), [["2026-10", 3000], ["2026-11", 5000]]);
  // The month they left in is not late before the 15th.
  assert.deepEqual(formerStaffDueRows([former], new Date(2026, 10, 13)).map(({ month }) => month), ["2026-10"]);
});

test("rent still recorded as owed by a tenant who moved out stays in the outstanding totals", () => {
  const now = new Date(2026, 10, 20);
  const owed = [
    { id: "a", month: "2026-10", dueAmount: 19000, paidAmount: 4000, status: "PARTIAL" as const, dueDate: new Date(2026, 9, 10), paidAt: null },
    { id: "b", month: "2026-11", dueAmount: 5000, paidAmount: 0, status: "UNPAID" as const, dueDate: new Date(2026, 10, 10), paidAt: null },
    { id: "c", month: "2026-09", dueAmount: 800, paidAmount: 800, status: "PAID" as const, dueDate: new Date(2026, 8, 10), paidAt: null },
  ];
  assert.deepEqual(departedRentDue(owed, now), { overdue: 20000, pastDue: 20000 });
  assert.deepEqual(departedRentDue([], now), { overdue: 0, pastDue: 0 });
  // Before the 10th the current month is owed but not yet past due.
  assert.deepEqual(departedRentDue(owed, new Date(2026, 10, 5)), { overdue: 20000, pastDue: 15000 });
  // Without a move-out day only the written months count.
  const unknownEnd = departed({ endedAt: null, payments: owed });
  const totals = dashboardLedgerTotals([], [], now, [unknownEnd]);
  assert.equal(totals.totalOverdueRent, 20000);
  assert.equal(totals.totalPastDueRent, 20000);
  assert.equal(totals.departedPastDueRent, 20000);
  const withActive = dashboardLedgerTotals([lease()], [], now, [unknownEnd]);
  assert.ok(withActive.totalOverdueRent > 20000);
  assert.equal(withActive.departedPastDueRent, 20000);
});

function departed(overrides: Partial<DepartedLease> = {}): DepartedLease {
  return { startDate: new Date(2026, 8, 1), endedAt: new Date(2026, 10, 20), monthlyRentAmount: 1000,
    serviceChargeType: null, serviceChargeValue: null, rentRates: [], payments: [], ...overrides };
}

test("a tenant who moved out owes every month through the move-out month, as the arrears report says", () => {
  const now = new Date(2026, 11, 20);
  // Left in November with nothing written down: October and November are owed (September is before the ledger starts).
  assert.deepEqual(departedLeaseDue([departed()], now), { overdue: 2000, pastDue: 2000 });
  // A written month keeps what was written, and nothing is owed after the move-out month.
  const paidOctober = { id: "oct", month: "2026-10", dueAmount: 1000, paidAmount: 1000, status: "PAID" as const, dueDate: new Date(2026, 9, 10), paidAt: null };
  assert.deepEqual(departedLeaseDue([departed({ payments: [paidOctober] })], now), { overdue: 1000, pastDue: 1000 });
  // Before the 10th of the month after, the move-out month is owed but not yet past due.
  assert.deepEqual(departedLeaseDue([departed({ endedAt: new Date(2026, 11, 2) })], new Date(2026, 11, 5)), { overdue: 3000, pastDue: 2000 });
  // A month written down after the move-out month still counts.
  const lateDecember = { id: "dec", month: "2026-12", dueAmount: 500, paidAmount: 0, status: "UNPAID" as const, dueDate: new Date(2026, 11, 10), paidAt: null };
  assert.deepEqual(departedLeaseDue([departed({ payments: [lateDecember] })], now), { overdue: 2500, pastDue: 2500 });
});

test("dashboard collection rate is collected money over due money", () => {
  const unpaid = dashboardRentCollection([lease(), lease({ id: "free", monthlyRentAmount: 0, serviceChargeType: null, serviceChargeValue: null })], "2026-10", new Date(2026, 10, 4));
  assert.equal(unpaid.totalCollected, 0);
  assert.equal(unpaid.collectionRate, 0);
});

test("the rent-due list includes months nobody entered, past their deadline only", () => {
  const now = new Date(2026, 11, 1); // 1 Dec: December is not late yet
  const { rows, tenantCount } = dashboardRentDueRows([
    lease({ id: "a", startDate: new Date(2026, 9, 1) }),
    lease({ id: "b", startDate: new Date(2026, 9, 1), payments: [
      { id: "oct", month: "2026-10", dueAmount: 1050, paidAmount: 1050, status: "PAID", dueDate: new Date(2026, 9, 10), paidAt: null },
    ] }),
  ], now);
  assert.deepEqual(rows.map((row) => [row.tenantLeaseId, row.month, row.amount]), [
    ["a", "2026-10", 1050], ["a", "2026-11", 1050], ["b", "2026-11", 1050],
  ]);
  assert.equal(tenantCount, 2);
});

test("the rent-due list shows a tenant once per shop, with every late month added up", () => {
  const { rows, tenantCount } = dashboardRentDueRows([
    lease({ id: "a", startDate: new Date(2026, 9, 1) }),
    lease({ id: "b", startDate: new Date(2026, 10, 1) }),
  ], new Date(2026, 10, 20));
  const groups = groupRentDueRows(rows);
  assert.equal(groups.length, tenantCount);
  assert.deepEqual(groups.map((g) => [g.tenantLeaseId, g.month, g.lastMonth, g.monthCount, g.amount]), [
    ["a", "2026-10", "2026-11", 2, 2100],
    ["b", "2026-11", "2026-11", 1, 1050],
  ]);
  assert.equal(groups.reduce((sum, g) => sum + g.amount, 0), rows.reduce((sum, r) => sum + r.amount, 0));
});

test("the menu's rent-due number is what the arrears page lists, tenants who left included", () => {
  const row = (month: string, dueAmount: number, paidAmount: number) => ({
    id: month, month, dueAmount, paidAmount, status: paidAmount >= dueAmount ? "PAID" as const : paidAmount > 0 ? "PARTIAL" as const : "UNPAID" as const,
    dueDate: new Date(`${month}-10`), paidAt: null,
  });
  const day = (value: string) => new Date(`${value}T00:00:00+06:00`);
  // [expected to be listed, start, left on (undefined: still here, null: day unknown), payments]
  const cases: [boolean, string, string | null | undefined, ReturnType<typeof row>[]][] = [
    [true, "2026-10-01", undefined, []],
    // Only the current month is unpaid: that belongs to the rent page.
    [false, "2026-10-01", undefined, [row("2026-10", 1050, 1050), row("2026-11", 1050, 1050)]],
    [false, "2026-12-01", undefined, []],
    [true, "2026-10-01", undefined, [row("2026-10", 1050, 1050), row("2026-11", 1050, 500)]],
    [true, "2026-01-01", undefined, [row("2026-08", 900, 100), row("2026-10", 1050, 1050), row("2026-11", 1050, 1050)]],
    // Left: owing a month nobody wrote down, settled, left before the accounts began, day unknown.
    [true, "2026-01-01", "2026-11-12", [row("2026-10", 1050, 1050)]],
    [false, "2026-01-01", "2026-10-31", [row("2026-10", 1050, 1050)]],
    [false, "2026-01-01", "2026-09-30", []],
    [false, "2026-01-01", null, []],
    [true, "2026-01-01", null, [row("2026-10", 1050, 0)]],
    // Left this month, everything before it paid.
    [false, "2026-10-01", "2026-12-05", [row("2026-10", 1050, 1050), row("2026-11", 1050, 1050)]],
  ];
  const now = new Date(2026, 11, 28);
  cases.forEach(([listed, start, left, payments], index) => {
    const terms = lease({ id: String(index), startDate: day(start), payments });
    const endedAt = typeof left === "string" ? day(left) : left;
    assert.equal(rentArrearsCount([left === undefined ? terms : { ...terms, endedAt }], now), listed ? 1 : 0, `count, case ${index}`);
    const reportLease: ArrearsLease = {
      ...terms, status: left === undefined ? "ACTIVE" : "VACATED", endDate: null, movedOutAt: endedAt ?? null, propertyDeleted: false,
      payments: payments.map(({ month, dueAmount, paidAmount }) => ({ month, dueAmount, paidAmount, adjustments: [] })),
    };
    assert.equal(buildRentArrearsReport([reportLease], "2026-08", "2026-11", false, now).owingTenants, listed ? 1 : 0, `page, case ${index}`);
  });
});
