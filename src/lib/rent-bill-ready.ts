import { rentBillPrintKeys, type RentBillPrintKey } from "@/lib/rent-bill-print";

// What was chosen for a bill: the charges that print, and the earlier dues carried on it.
export type BillChoice = { selected: RentBillPrintKey[]; arrearsIds: string[] };

export function readBillChoice(selected: unknown, arrearsIds: unknown): BillChoice | null {
  if (!Array.isArray(selected) || !Array.isArray(arrearsIds) || arrearsIds.length > 600) return null;
  if (!selected.every((key) => (rentBillPrintKeys as readonly unknown[]).includes(key))) return null;
  if (!arrearsIds.every((id) => typeof id === "string" && id)) return null;
  if (!selected.length && !arrearsIds.length) return null;
  return { selected: [...new Set(selected)] as RentBillPrintKey[], arrearsIds: [...new Set(arrearsIds)] as string[] };
}

// A saved bill is waiting to be printed until a print newer than it exists.
export function isBillReady(preparedAt: Date | null | undefined, printedAt: Date | null | undefined) {
  return Boolean(preparedAt && (!printedAt || preparedAt > printedAt));
}

// The choice a bill form starts from: the saved one while it waits, else what was last printed.
export function startingChoice(
  ready: { selected: unknown; arrearsIds: unknown; preparedAt: Date } | null,
  print: { rows: unknown; printedAt: Date } | null,
): BillChoice | null {
  if (ready && isBillReady(ready.preparedAt, print?.printedAt)) return readBillChoice(ready.selected, ready.arrearsIds);
  if (!print || !Array.isArray(print.rows)) return null;
  const rows = print.rows as { key: string; lines?: { id: string }[] }[];
  return readBillChoice(
    rows.map((row) => row.key).filter((key) => key !== "ARREARS"),
    rows.find((row) => row.key === "ARREARS")?.lines?.map((line) => line.id) ?? [],
  );
}
