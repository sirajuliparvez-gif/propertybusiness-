import { dhakaISO } from "@/lib/dhaka-time";
import { isPaymentMonth, paymentMonthRange } from "@/lib/payment-month";
import { LEDGER_START_MONTH } from "@/lib/rent-ledger";
import { numericRentRates, rentTermsDueAmount, resolveRentTermsForMonth } from "@/lib/rent-terms";

// What one shop still owes, month by month. Shared by the one-shop collection and the
// several-shops-together collection so both always agree.

export function leaseFallbackTerms(lease: {
  monthlyRentAmount: unknown;
  serviceChargeType: "FLAT" | "PERCENTAGE" | null;
  serviceChargeValue: unknown;
}) {
  return {
    monthlyRentAmount: Number(lease.monthlyRentAmount),
    serviceChargeType: lease.serviceChargeType,
    serviceChargeValue: lease.serviceChargeValue == null ? null : Number(lease.serviceChargeValue),
  };
}

export function addMonthsToMonthStr(monthStr: string, offset: number) {
  const [year, month] = monthStr.split("-").map(Number);
  const date = new Date(year, month - 1 + offset, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

type Amount = number | { toString(): string };

// Whether the lease has begun by this month. Rent of an earlier month is not owed: the ledger never
// shows it, so money put there would disappear from the tenant's page.
export function leaseStartedBy(startDate: Date, month: string) {
  return dhakaISO(startDate).slice(0, 7) <= month;
}

export type BalanceLease<P extends { month: string; dueAmount: Amount; paidAmount: Amount }> = {
  startDate: Date;
  endDate: Date | null;
  movedOutAt: Date | null;
  status: string;
  monthlyRentAmount: Amount;
  serviceChargeType: "FLAT" | "PERCENTAGE" | null;
  serviceChargeValue: Amount | null;
  rentRates: Parameters<typeof numericRentRates>[0];
  rentPayments: P[];
};

export function multiMonthBalances<P extends { month: string; dueAmount: Amount; paidAmount: Amount }>(
  lease: BalanceLease<P>,
  currentMonth: string
) {
  const start = dhakaISO(lease.startDate).slice(0, 7);
  const firstTracked = start > LEDGER_START_MONTH ? start : LEDGER_START_MONTH;
  const lastAdvance = addMonthsToMonthStr(currentMonth, 36);
  const endDate = lease.movedOutAt ?? lease.endDate;
  const lastEligible = lease.status === "ACTIVE"
    ? lastAdvance
    : endDate ? dhakaISO(endDate).slice(0, 7) : currentMonth;
  const last = lastEligible < lastAdvance ? lastEligible : lastAdvance;
  const recorded = new Map(lease.rentPayments.map((payment) => [payment.month, payment]));
  const months = new Set([
    ...(firstTracked <= last ? paymentMonthRange(firstTracked, last, 600) : []),
    ...recorded.keys(),
  ]);
  const rates = numericRentRates(lease.rentRates);
  const terms = leaseFallbackTerms(lease);
  return [...months].sort().flatMap((month) => {
    if (!isPaymentMonth(month) || month < start || month > last) return [];
    const payment = recorded.get(month);
    const due = payment ? Number(payment.dueAmount) : rentTermsDueAmount(resolveRentTermsForMonth(terms, rates, month));
    const dueCents = Math.round(due * 100);
    const paidCents = Math.round(Number(payment?.paidAmount ?? 0) * 100);
    const remainingCents = dueCents - paidCents;
    return remainingCents > 0 ? [{ month, payment, dueCents, remainingCents }] : [];
  });
}

// What can be collected from a lease, active or ended. An ended lease with no leaving day owes only
// the months that were written down: how long the tenant stayed is not known.
export function collectableBalances<P extends { month: string; dueAmount: Amount; paidAmount: Amount }>(
  lease: BalanceLease<P>, currentMonth: string,
) {
  const balances = multiMonthBalances(lease, currentMonth);
  return lease.status === "ACTIVE" || lease.movedOutAt || lease.endDate ? balances : balances.filter(({ payment }) => payment);
}
