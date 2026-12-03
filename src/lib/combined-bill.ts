import { rentBillPrintKeys, type ArrearsCandidate, type RentBillPrintRow, type RentBillPrintRowKey } from "@/lib/rent-bill-print";

// One bill for several units: each charge is added up across the units. Only meter readings and
// nothing else stays unit by unit, tagged with the unit number.
export function combineBillRows(units: { unit: string; rows: RentBillPrintRow[] }[]): RentBillPrintRow[] {
  const keys: RentBillPrintRowKey[] = [...rentBillPrintKeys, "ARREARS"];
  return keys.flatMap((key) => {
    const found = units.flatMap(({ unit, rows }) => rows.filter((row) => row.key === key).map((row) => ({ unit, row })));
    if (!found.length) return [];
    const dues = found.flatMap(({ row }) => (row.dueCents == null ? [] : [row.dueCents]));
    const details = new Map<string, ArrearsCandidate>();
    for (const due of found.flatMap(({ row }) => row.details ?? [])) {
      const group = `${due.kind}|${due.type ?? ""}|${due.month}`;
      const sum = details.get(group);
      details.set(group, sum
        ? { ...sum, meterLabel: null, remainingCents: sum.remainingCents + due.remainingCents, dueCents: sum.dueCents + due.dueCents, paidCents: sum.paidCents + due.paidCents }
        : { ...due, meterLabel: null });
    }
    return [{
      key,
      dueCents: dues.length ? dues.reduce((total, cents) => total + cents, 0) : null,
      remainingCents: found.reduce((total, { row }) => total + row.remainingCents, 0),
      lines: found.flatMap(({ row }) => row.lines),
      readings: found.flatMap(({ unit, row }) => row.readings.map((reading) => ({ ...reading, meter: [unit, reading.meter].filter(Boolean).join(" · ") }))),
      ...(details.size ? { details: [...details.values()].sort((a, b) => a.month.localeCompare(b.month) || a.kind.localeCompare(b.kind)) } : {}),
    }];
  });
}
