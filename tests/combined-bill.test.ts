import assert from "node:assert/strict";
import test from "node:test";
import { combineBillRows } from "@/lib/combined-bill";
import type { RentBillPrintRow } from "@/lib/rent-bill-print";

const row = (over: Partial<RentBillPrintRow>): RentBillPrintRow => ({ key: "RENT", dueCents: 960000, remainingCents: 960000, lines: [], readings: [], ...over });

test("charges add up across units and a charge nobody has stays blank", () => {
  const rows = combineBillRows([
    { unit: "05", rows: [row({}), row({ key: "GAS", dueCents: null, remainingCents: 0 })] },
    { unit: "06", rows: [row({ remainingCents: 100 }), row({ key: "GAS", dueCents: null, remainingCents: 0 })] },
  ]);
  assert.deepEqual(rows.map((r) => [r.key, r.dueCents, r.remainingCents]), [["RENT", 1920000, 960100], ["GAS", null, 0]]);
});

test("meter readings keep their unit number and earlier dues merge month by month", () => {
  const due = { id: "x", month: "2026-11", kind: "rent" as const, remainingCents: 100, dueCents: 100, paidCents: 0 };
  const reading = { current: 20, previous: 10, units: 10 };
  const rows = combineBillRows([
    { unit: "05", rows: [row({ key: "ELECTRICITY", readings: [reading] }), row({ key: "ARREARS", details: [due] })] },
    { unit: "06", rows: [row({ key: "ELECTRICITY", readings: [{ ...reading, meter: "2" }] }), row({ key: "ARREARS", details: [due] })] },
  ]);
  assert.deepEqual(rows[0].readings.map((r) => r.meter), ["05", "06 · 2"]);
  assert.deepEqual(rows[1].details?.map((d) => [d.month, d.remainingCents]), [["2026-11", 200]]);
});
