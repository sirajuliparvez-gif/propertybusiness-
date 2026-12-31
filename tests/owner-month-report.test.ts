import assert from "node:assert/strict";
import test from "node:test";
import {
  columnAmounts, joinEqualMonths, ownerMonthCash, ownerMonthResult, rentColumns, rentGrid, roundToTotal, type RentOfMonth,
} from "@/lib/owner-month-report";
import { reportAmount, reportDate, reportDigits, reportMonthName } from "@/lib/report-format";

const entry = (type: string, amount: number, propertyId: string | null = "a", billType: string | null = null) => ({ type, amount, propertyId, billType });
const rent = (leaseId: string, month: string, amount: number, more: Partial<RentOfMonth> = {}): RentOfMonth =>
  ({ leaseId, unit: leaseId, tenant: `T${leaseId}`, left: false, propertyId: "a", propertyName: "ক", month, amount, ...more });

test("the month's full rent to market owners and salary count, not what was paid of them", () => {
  const result = ownerMonthResult({
    entries: [
      entry("RENT_RECEIVED_FROM_TENANT", 1000), entry("SERVICE_CHARGE_RECEIVED_FROM_TENANT", 50), entry("RENT_RECEIVED_FROM_TENANT", 700, "b"),
      // Paid now, for whichever month: the dues below count instead.
      entry("RENT_PAID_TO_OWNER", 300), entry("PAYROLL_EXPENSE", 90),
      entry("OTHER", 40), entry("MAINTENANCE_EXPENSE", 10, null),
      // Neither earned nor spent.
      entry("DOWNPAYMENT_RECEIVED_FROM_TENANT", 5000), entry("OWNER_WITHDRAWAL", 900, null), entry("UTILITY_REIMBURSEMENT_FROM_TENANT", 60, "a", "ELECTRICITY"),
      // Service charge taken with the bills is our own income.
      entry("UTILITY_REIMBURSEMENT_FROM_TENANT", 20, "b", "SERVICE_TAX"),
    ],
    landlords: [{ propertyId: "a", due: 800, paid: 300 }, { propertyId: "b", due: 0, paid: 0 }],
    salaries: [{ propertyId: "a", due: 100, paid: 0 }, { propertyId: null, due: 30, paid: 45 }],
    markets: [{ id: "b", name: "মার্কেট-২" }, { id: "a", name: "মার্কেট-১" }],
  });
  assert.deepEqual(
    [result.rent, result.otherIncome, result.landlords, result.salary, result.otherCost, result.profit],
    [1750, 20, 800, 145, 50, 775],
  );
  assert.deepEqual(result.markets.map((m) => [m.name, m.profit]), [["মার্কেট-১", 110], ["মার্কেট-২", 720], [null, -55]]);
  assert.equal(result.markets.reduce((sum, m) => sum + m.profit, 0), result.profit);
});

test("all money that moved is listed once, unknown kinds included", () => {
  const cash = ownerMonthCash([
    { type: "RENT_RECEIVED_FROM_TENANT", incoming: true, amount: 100.1 }, { type: "DOWNPAYMENT_RECEIVED_FROM_TENANT", incoming: true, amount: 50 },
    { type: "SOMETHING_NEW", incoming: true, amount: 1 }, { type: "RENT_PAID_TO_OWNER", incoming: false, amount: 30 },
    { type: "OTHER", incoming: false, amount: 5 }, { type: "MAINTENANCE_EXPENSE", incoming: false, amount: 6 },
  ]);
  assert.deepEqual(cash.cameIn, { rows: [{ kind: "rent", amount: 100.1 }, { kind: "deposit", amount: 50 }, { kind: "rest", amount: 1 }], total: 151.1 });
  assert.deepEqual(cash.wentOut, { rows: [{ kind: "landlords", amount: 30 }, { kind: "otherCost", amount: 11 }], total: 41 });
  assert.equal(cash.change, 110.1);
});

test("whole-taka lines still add up to the whole-taka total", () => {
  assert.deepEqual(roundToTotal([1329467.5, 780229.5]).reduce((a, b) => a + b, 0), 2109697);
  assert.deepEqual(roundToTotal([0.4, 0.4, 0.4]), [1, 0, 0]);
  assert.deepEqual(roundToTotal([100.5, -50.5, -20.2]).reduce((a, b) => a + b, 0), 30);
  assert.deepEqual(roundToTotal([]), []);
});

test("the grid adds the same month together, keeps every month and orders as asked", () => {
  const entries = [
    rent("10", "2026-12", 5), rent("9", "2026-11", 20), rent("9", "2026-12", 10), rent("9", "2026-12", 10.5), rent("2", "2026-12", 0),
    rent("1", "2026-12", 7, { propertyId: "b", propertyName: "আ" }),
  ];
  const shops = rentGrid(entries, "shop").find((m) => m.id === "a")!;
  assert.deepEqual(shops.rows.map((row) => [row.unit, row.total]), [["9", 40.5], ["10", 5]]);
  assert.deepEqual(shops.rows[0].months, [{ month: "2026-11", amount: 20 }, { month: "2026-12", amount: 20.5 }]);
  assert.equal(shops.total, 45.5);
  assert.deepEqual(rentGrid([rent("1", "2026-12", 1), rent("2", "2026-12", 9)], "biggest")[0].rows.map((row) => row.unit), ["2", "1"]);
});

test("every month of a shop has a column, across a new year too", () => {
  const months = ["2026-04", "2026-09", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03"];
  const [market] = rentGrid(months.map((month) => rent("1", month, 10)), "shop");
  const columns = rentColumns(market.rows, "2027-01", "2026-10");
  assert.deepEqual(columns.map((c) => c.month ?? c.key), ["earlier", "2026-11", "2026-12", "2027-01", "later"]);
  assert.deepEqual(columns.flatMap((c) => columnAmounts(market.rows[0], c, "2027-01").map((a) => a.month)), months);
});

test("months before the accounts began and a single month ahead", () => {
  const [plain] = rentGrid([rent("1", "2026-10", 10)], "shop");
  assert.deepEqual(rentColumns(plain.rows, "2026-10", "2026-10").map((c) => c.month), ["2026-10"]);
  const [ahead] = rentGrid([rent("1", "2027-01", 10), rent("2", "2026-08", 3)], "shop");
  assert.deepEqual(rentColumns(ahead.rows, "2026-12", "2026-10").map((c) => c.month ?? c.key), ["earlier", "2026-10", "2026-11", "2026-12", "2027-01"]);
});

test("months in a row with the same rent are named together, others apart", () => {
  const list = [["2026-08", 400], ["2026-11", 5], ["2026-12", 5], ["2027-01", 5], ["2027-02", 6]] as const;
  assert.deepEqual(joinEqualMonths(list.map(([month, amount]) => ({ month, amount }))).map((g) => [g.from, g.to, g.amount]),
    [["2026-08", "2026-08", 400], ["2026-11", "2027-01", 15], ["2027-02", "2027-02", 6]]);
});

test("numbers and months in the reader's language", () => {
  assert.equal(reportAmount(-141004, "bn"), "১,৪১,০০৪");
  assert.equal(reportAmount(12689.5, "bn"), "১২,৬৮৯.৫০");
  assert.equal(reportAmount(2109697, "en"), "21,09,697");
  assert.equal(reportDigits("308/এ", "bn"), "৩০৮/এ");
  assert.equal(reportMonthName("2026-12", "bn"), "ডিসেম্বর");
  assert.equal(reportDate(new Date("2026-12-30T20:00:00Z"), "bn"), "৩১ ডিসেম্বর ২০২৬");
  assert.equal(reportDate(new Date("2026-12-31T05:00:00Z"), "en"), "31 December 2026");
  assert.equal(reportMonthName("2026-04", "en", "2027"), "April 2026");
});
