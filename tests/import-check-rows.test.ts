import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { checkRows, readAmount, readDay, readMonth } from "../src/lib/import-export/check-rows";
import { isKnownUtilityType, parsePaymentMethod, parseYesNo } from "../src/lib/import-export/enums";
import { num, readSheetRows, str } from "../src/lib/import-export/excel-utils";
import { EXPENSE_COLUMNS, RENT_PAYMENT_COLUMNS, UTILITY_BILL_COLUMNS } from "../src/lib/import-export/sheets";

const TODAY = "2027-05-31";
const sheet = (columns: readonly string[], rows: (string | number | Date | null)[][]) => {
  const made = new ExcelJS.Workbook().addWorksheet("x");
  made.addRow([...columns]);
  rows.forEach((row) => made.addRow(row));
  return readSheetRows(made);
};
const rent = (month: string | Date, paid: string | number, day: string | Date = "2027-05-31", way = "ক্যাশ") =>
  ["মার্কেট", "1", "আলম", month, 10000, "", paid, "", day, way];

test("an amount is read however it is written, and refused when it is not a figure", () => {
  for (const typed of [10000, "10000", "10,000", "১০,০০০", "৳ ১০,০০০", "10000/-"]) assert.equal(readAmount(typed), 10000);
  assert.equal(readAmount("১২.৫"), 12.5);
  for (const typed of ["দশ হাজার", "10 হাজার", -500, "-500", "", new Date(), Infinity, 1e12]) assert.equal(readAmount(typed), null);
});

test("dates are day first, and an impossible day is refused", () => {
  const iso = (value: string | Date) => readDay(value)?.toISOString().slice(0, 10);
  assert.equal(iso("2027-05-06"), "2027-05-06");
  assert.equal(iso("06/05/2027"), "2027-05-06");
  assert.equal(iso("৬/৫/২০২৭"), "2027-05-06");
  for (const typed of ["31/02/2027", "2027-13-01", "গতকাল", "5"]) assert.equal(iso(typed), undefined);
});

test("a month Excel turned into a date is still that month", () => {
  assert.equal(readMonth(new Date("2027-05-01")), "2027-05");
  assert.equal(readMonth("২০২৭-০৫"), "2027-05");
  assert.equal(readMonth("মে"), null);
});

test("good rows go on with plain values; bad ones are named by their own line in the file", () => {
  const { rows, errors } = checkRows("ভাড়া", sheet(RENT_PAYMENT_COLUMNS, [
    rent("2027-05", "১০,০০০"), rent("2027-05", "দশ হাজার"), [], rent("মে", 10), rent("2027-05", 10, "2027-06-01"), rent("2027-05", 10, "2027-05-31", "কেশ"),
    rent(new Date("2027-05-01"), ""),
  ]), TODAY);
  assert.deepEqual(rows.map((row) => [str(row, "মাস (YYYY-MM)"), num(row, "পরিশোধিত পরিমাণ")]), [["2027-05", 10000], ["2027-05", null]]);
  assert.deepEqual(errors.map((error) => error.row), [3, 5, 6, 7]);
});

test("a negative expense and an unknown bill type are refused, an empty bill row is not", () => {
  assert.equal(checkRows("খরচ", sheet(EXPENSE_COLUMNS, [["ম", "", "মেরামত", -500, "2027-05-31", "ক্যাশ", ""]]), TODAY).errors.length, 1);
  const bills = checkRows("বিল", sheet(UTILITY_BILL_COLUMNS, [
    ["ম", "1", "কারেন্ট", 700, "2027-06-10", "না"], ["ম", "1", "", 700, "2027-06-10", "না"],
    ["ম", "1", "", "", "2027-06-10", "না"], ["ম", "1", "বিদ্যুৎ", 700, "2027-06-10", "না"],
  ]), TODAY);
  assert.deepEqual(bills.errors.map((error) => error.row), [2, 3]);
  assert.equal(bills.rows.length, 2);
});

test("words and headers typed with split letters are the same words", () => {
  const split = (word: string) => word.replaceAll("\u09df", "\u09af\u09bc").replaceAll("\u09dc", "\u09a1\u09bc");
  assert.equal(parseYesNo(split("হ্যাঁ")), true);
  assert.equal(isKnownUtilityType(split("ময়লা বিল")), true);
  assert.equal(isKnownUtilityType("কারেন্ট"), false);
  assert.equal(parsePaymentMethod("কেশ"), null);
  const [row] = sheet(RENT_PAYMENT_COLUMNS.map(split), [rent("2027-05", 10)]);
  assert.equal(num(row, "বকেয়া পরিমাণ"), 10000);
});
