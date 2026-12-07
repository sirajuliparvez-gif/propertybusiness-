import { test } from "node:test";
import assert from "node:assert/strict";
import { receiptsByShop, splitRentCash, summarizeReceipts } from "../src/lib/rent-cash";

const row = (forMonth: string, amount: number, day = "2026-12-03") => ({ forMonth, amount, paidOn: new Date(`${day}T00:00:00Z`) });

test("money received in a month is split by the month it pays for", () => {
  const cash = splitRentCash([row("2026-12", 160750), row("2026-11", 35200), row("2026-10", 15200), row("2027-01", 500.1), row("2027-02", 500.2)], "2026-12");
  assert.deepEqual(cash, { total: 212150.3, current: 160750, earlier: 50400, later: 1000.3 });
});

test("a month with no money is all zero", () => {
  assert.deepEqual(splitRentCash([], "2026-12"), { total: 0, current: 0, earlier: 0, later: 0 });
});

test("one line per rent month and day, oldest rent month first", () => {
  const lines = summarizeReceipts(
    [row("2026-12", 100), row("2026-11", 15200), row("2026-11", 20000), row("2026-11", 50, "2026-12-05")],
    (date) => date.toISOString().slice(0, 10),
  );
  assert.deepEqual(lines.map((line) => [line.forMonth, line.amount, line.paidOn.toISOString().slice(0, 10)]), [
    ["2026-11", 35200, "2026-12-03"], ["2026-11", 50, "2026-12-05"], ["2026-12", 100, "2026-12-03"],
  ]);
});

const line = (leaseId: string, tenantName: string, forMonth: string, amount: number, day: string, propertyName = "মার্কেট-৩") => ({
  leaseId, tenantName, unitLabel: "৯", propertyName, forMonth, amount, paidOn: new Date(`${day}T06:00:00Z`),
});
const day = (date: Date) => date.toISOString().slice(0, 10);

test("one row per shop splits the money into this month, older dues and advance", () => {
  const rows = [
    line("a", "রহিম", "2026-10", 12000, "2026-12-07"),
    line("a", "রহিম", "2026-11", 12000, "2026-12-07"),
    line("a", "রহিম", "2026-12", 12000, "2026-12-07"),
    line("a", "রহিম", "2027-01", 12000, "2026-12-20"),
    line("b", "করিম", "2026-12", 5000, "2026-12-03"),
  ].map((row) => ({ ...row, propertyId: "m3" }));
  const [karim, rahim] = receiptsByShop(rows, "2026-12", day);
  assert.equal(karim.leaseId, "b");
  assert.deepEqual([karim.current, karim.earlier, karim.advance, karim.total], [5000, 0, 0, 5000]);
  assert.deepEqual([rahim.current, rahim.earlier, rahim.advance, rahim.total], [12000, 24000, 12000, 48000]);
  assert.deepEqual(rahim.earlierMonths, ["2026-10", "2026-11"]);
  assert.deepEqual(rahim.advanceMonths, ["2027-01"]);
  assert.deepEqual(rahim.days.map(day), ["2026-12-07", "2026-12-20"]);
});

test("bill money gets its own column, and a shop that paid only bills still gets a row", () => {
  const rent = [line("a", "রহিম", "2026-12", 12000, "2026-12-07")].map((row) => ({ ...row, propertyId: "m3" }));
  const bill = (leaseId: string, tenantName: string, billType: string | null, amount: number, on: string) => ({
    leaseId, tenantName, unitLabel: "৯", propertyId: "m3", propertyName: "মার্কেট-৩", billType, amount, paidOn: new Date(`${on}T06:00:00Z`),
  });
  const [karim, rahim] = receiptsByShop(rent, "2026-12", day, [
    bill("a", "রহিম", "WATER", 300, "2026-12-09"),
    bill("a", "রহিম", "ELECTRICITY", 1450.5, "2026-12-07"),
    // Paid rent ahead earlier, so this month only the service charge came.
    bill("b", "করিম", "SERVICE_TAX", 800, "2026-12-03"),
  ]);
  assert.deepEqual([rahim.current, rahim.bills, rahim.total], [12000, 1750.5, 13750.5]);
  assert.deepEqual(rahim.billTypes, ["ELECTRICITY", "WATER"]);
  assert.deepEqual(rahim.days.map(day), ["2026-12-07", "2026-12-09"]);
  assert.deepEqual([karim.current, karim.advance, karim.bills, karim.total], [0, 0, 800, 800]);
  assert.deepEqual(karim.billTypes, ["SERVICE_TAX"]);
});
