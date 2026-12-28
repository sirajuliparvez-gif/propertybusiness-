import assert from "node:assert/strict";
import test from "node:test";
import { paidAfter, salaryAdvance, salaryAdvanceMonths } from "@/lib/salary-advance";
import { buildMonthlySalaryReport } from "@/lib/monthly-salary-report";

const base = { status: "ACTIVE", salaryAmount: 10000, joinedMonth: "2026-10", leftMonth: null, currentMonth: "2026-12", records: [] };

test("the months that can be paid ahead cross the year", () => {
  assert.deepEqual(salaryAdvanceMonths("2026-12"), ["2027-01", "2027-02", "2027-03"]);
  assert.deepEqual(salaryAdvanceMonths("2026-10"), ["2026-11", "2026-12", "2027-01"]);
});

test("part of a month paid ahead leaves the rest, a full one drops out", () => {
  const result = salaryAdvance({ ...base, records: [
    { month: "2026-12", dueAmount: 10000, amountPaid: 10000 },
    { month: "2027-01", dueAmount: 10000, amountPaid: 5000.5 },
    { month: "2027-02", dueAmount: 10000, amountPaid: 10000 },
  ] });
  assert.deepEqual(result.advanceMonths.map((m) => [m.month, m.gap]), [["2027-01", 4999.5], ["2027-03", 10000]]);
  assert.equal(result.advanceTaken, 15000.5);
});

test("nobody switched off or gone can be paid ahead, and none before joining", () => {
  assert.equal(salaryAdvance({ ...base, status: "INACTIVE" }).advanceMonths.length, 0);
  assert.equal(salaryAdvance({ ...base, status: "TERMINATED", leftMonth: "2026-12" }).advanceMonths.length, 0);
  assert.deepEqual(salaryAdvance({ ...base, joinedMonth: "2027-02" }).advanceMonths.map((m) => m.month), ["2027-02", "2027-03"]);
});

test("someone who left owes back what was paid for months after the last one worked", () => {
  const records = [
    { month: "2026-11", dueAmount: 10000, amountPaid: 10000 },
    { month: "2026-12", dueAmount: 10000, amountPaid: 2000 },
    { month: "2027-01", dueAmount: 10000, amountPaid: 5000 },
  ];
  assert.equal(salaryAdvance({ ...base, status: "TERMINATED", leftMonth: "2026-12", records }).advanceTaken, 5000);
  assert.equal(salaryAdvance({ ...base, status: "TERMINATED", leftMonth: "2026-11", records }).advanceTaken, 7000);
  // Months go by after they leave: the money is still to come back.
  assert.equal(salaryAdvance({ ...base, status: "TERMINATED", leftMonth: "2026-12", currentMonth: "2027-03", records }).advanceTaken, 5000);
  assert.equal(paidAfter([], "2026-12").total, 0);
});

test("the salary report asks nothing for a month after someone left", () => {
  const person = { id: "s", name: "S", role: "Guard", propertyId: null, propertyName: null, joinedAt: new Date("2026-10-01"),
    terminatedAt: new Date("2026-12-20"), status: "TERMINATED", salaryAmount: 10000 };
  const report = (amountPaid: number, status = "TERMINATED") => buildMonthlySalaryReport([{ ...person, status, terminatedAt: status === "ACTIVE" ? null : person.terminatedAt,
    payment: { dueAmount: 10000, amountPaid, paidAt: null } }], "2027-01");
  assert.equal(report(5000).totals.remaining, 0);
  assert.equal(report(5000).totals.paid, 5000);
  assert.equal(report(0).rows.length, 0);
  assert.equal(report(5000, "ACTIVE").totals.remaining, 5000);
});
