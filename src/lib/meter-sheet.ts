import { dhakaISO } from "@/lib/dhaka-time";
import { electricityAmountAtRate } from "@/lib/electricity-consumption";

type SheetBill = {
  month: string;
  dueDate: Date;
  createdAt: Date;
  amount: number;
  meterReading: number | null;
  previousMeterReadingOverride: number | null;
  meterLabel: string | null;
  tenantLeaseId: string | null;
};

export type MeterLine = {
  meterLabel: string | null;
  previous: number | null;
  // This month's bill, when it is already made.
  done: { reading: number | null; amount: number } | null;
};

const byDate = (a: SheetBill, b: SheetBill) => a.dueDate.getTime() - b.dueDate.getTime() || a.createdAt.getTime() - b.createdAt.getTime();

// The meters of one shop for one month: a line for each named meter it has ever had, and the plain
// one unless every bill so far carries a name. `bills` are the shop's electricity bills. When the
// tenant changed during the month (`startDay` is the day this one came), the last tenant's closing
// bill is not this tenant's bill, and its reading is where this tenant starts from.
export function meterLines(bills: SheetBill[], month: string, leaseId: string, startDay: string): MeterLine[] {
  const sorted = [...bills].sort(byDate);
  const isTheirs = (bill: SheetBill) => bill.tenantLeaseId === leaseId || (bill.tenantLeaseId === null && dhakaISO(bill.dueDate) >= startDay);
  const labels = [...new Set(sorted.map((bill) => bill.meterLabel))].sort((a, b) => (a ?? "").localeCompare(b ?? "", "bn"));
  return (labels.length ? labels : [null]).map((meterLabel) => {
    const own = sorted.filter((bill) => bill.meterLabel === meterLabel);
    const bill = own.find((item) => item.month === month && isTheirs(item));
    return {
      meterLabel,
      previous: own.filter((item) => item.meterReading != null && (item.month < month || (item.month === month && !isTheirs(item)))).at(-1)?.meterReading ?? null,
      done: bill ? { reading: bill.meterReading, amount: bill.amount } : null,
    };
  });
}

// What one line comes to. `problem` stops it from being saved; an empty line is simply left out.
export function meterLineResult({ reading, previous, rate, amount, fixedAmount }: {
  reading: string;
  previous: string;
  rate: string;
  // Typed over the worked-out amount; null when untouched.
  amount: string | null;
  // The tenant's bill is a fixed sum whatever the meter says.
  fixedAmount: string | null;
}) {
  const empty = reading.trim() === "";
  const units = empty || previous.trim() === "" ? null : Math.round((Number(reading) - Number(previous)) * 1000) / 1000;
  const money = fixedAmount ?? amount ?? electricityAmountAtRate(units, rate);
  const problem = empty ? null
    : units != null && units < 0 ? "meterLess" as const
    : units === null && fixedAmount == null && amount == null ? "meterNeedsPrevious" as const
    : units === 0 && !Number(money) ? "meterNoUse" as const
    : !(Number(money) > 0) ? "meterNeedsRate" as const
    : null;
  return { units, money, problem, ready: !empty && problem === null };
}
