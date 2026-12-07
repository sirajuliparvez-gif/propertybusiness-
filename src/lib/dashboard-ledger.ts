import { dhakaNow, dhakaMonthKey, dhakaISO } from "@/lib/dhaka-time";
import { buildRentLedger, pastDueEntries, totalOverdue, totalPastDue, isMonthPastDue, RENT_DUE_DAY, SALARY_DUE_DAY, LEDGER_START_MONTH, type ExistingRentPaymentRow } from "@/lib/rent-ledger";
import { collectionRatePercent } from "@/lib/collection-rate";
import { rentTermsDueAmount, resolveRentTermsForMonth, type RentTerms, type EffectiveRentTerms } from "@/lib/rent-terms";

export type DashboardLease = RentTerms & {
  id: string;
  propertyId: string;
  tenantName: string;
  propertyName: string;
  unitLabel: string;
  startDate: Date;
  rentRates: EffectiveRentTerms[];
  payments: ExistingRentPaymentRow[];
};

export type DashboardEmployee = {
  joinedAt: Date;
  salaryAmount: number;
  payments: ExistingRentPaymentRow[];
};

// Use the same ledger as the directory pages, including historical rate changes,
// recorded snapshots and the cutover for unrecorded months. No UI-only history
// (payment methods, utility badges or vacant-unit options) is needed here.
// Rent months that were recorded as unpaid or part-paid, judged against today.
export function departedRentDue(rows: ExistingRentPaymentRow[], now = dhakaNow()) {
  let overdue = 0;
  let pastDue = 0;
  for (const row of rows) {
    const gap = Math.max(0, row.dueAmount - row.paidAmount);
    if (gap <= 0) continue;
    overdue += gap;
    if (isMonthPastDue(row.month, RENT_DUE_DAY, now)) pastDue += gap;
  }
  return { overdue, pastDue };
}

export type DepartedLease = RentTerms & {
  startDate: Date;
  // The move-out day (or the end date when no move-out day was written); null when neither is known.
  endedAt: Date | null;
  rentRates: EffectiveRentTerms[];
  payments: ExistingRentPaymentRow[];
};

// Rent still owed by tenants who have moved out, by the same rule as the arrears report and the
// deposit settlement: every month through the move-out month is owed (a month nobody wrote down
// too, from LEDGER_START_MONTH on), and a month written down after that keeps what was written.
// Without a move-out day only the written months count.
export function departedLeaseDue(leases: DepartedLease[], now = dhakaNow()) {
  let overdue = 0;
  let pastDue = 0;
  const currentMonth = dhakaMonthKey(now);
  for (const lease of leases) {
    const endMonth = lease.endedAt ? dhakaISO(lease.endedAt).slice(0, 7) : null;
    const lastMonth = endMonth && endMonth > currentMonth ? currentMonth : endMonth;
    if (lastMonth) {
      const [year, month] = lastMonth.split("-").map(Number);
      const ledger = buildRentLedger(
        lease.startDate,
        (key) => rentTermsDueAmount(resolveRentTermsForMonth(lease, lease.rentRates, key)),
        lease.payments.filter((payment) => payment.month <= lastMonth),
        new Date(year, month - 1, 15),
        RENT_DUE_DAY,
      );
      for (const entry of ledger) {
        if (entry.gap <= 0) continue;
        overdue += entry.gap;
        if (isMonthPastDue(entry.month, RENT_DUE_DAY, now)) pastDue += entry.gap;
      }
    }
    const later = departedRentDue(lease.payments.filter((payment) => !lastMonth || payment.month > lastMonth), now);
    overdue += later.overdue;
    pastDue += later.pastDue;
  }
  return { overdue, pastDue };
}

export function dashboardLedgerTotals(leases: DashboardLease[], employees: DashboardEmployee[], now = dhakaNow(), departedLeases: DepartedLease[] = []) {
  const departed = departedLeaseDue(departedLeases, now);
  let totalPastDueRent = departed.pastDue;
  let totalOverdueRent = departed.overdue;
  for (const lease of leases) {
    const ledger = buildRentLedger(lease.startDate, (month) => rentTermsDueAmount(resolveRentTermsForMonth(lease, lease.rentRates, month)), lease.payments, now, RENT_DUE_DAY);
    totalPastDueRent += totalPastDue(ledger);
    totalOverdueRent += totalOverdue(ledger);
  }
  let totalPastDuePayroll = 0;
  let totalOverduePayroll = 0;
  for (const employee of employees) {
    const ledger = buildRentLedger(employee.joinedAt, employee.salaryAmount, employee.payments, now, SALARY_DUE_DAY);
    totalPastDuePayroll += totalPastDue(ledger);
    totalOverduePayroll += totalOverdue(ledger);
  }
  return {
    totalPastDueRent, totalOverdueRent, totalPastDuePayroll, totalOverduePayroll,
    // The part of the rent figures owed by tenants who have already left.
    departedPastDueRent: departed.pastDue, departedOverdueRent: departed.overdue,
  };
}

export function dashboardRentCollection(leases: DashboardLease[], month: string, now = dhakaNow()) {
  const currentMonth = dhakaMonthKey(now);
  const payments = leases.flatMap((lease) => {
    const row = lease.payments.find((payment) => payment.month === month);
    if (!row && month < LEDGER_START_MONTH) return [];
    const startMonth = `${lease.startDate.getFullYear()}-${String(lease.startDate.getMonth() + 1).padStart(2, "0")}`;
    if (!row && startMonth > month) return [];
    // Match Rent Collection: recorded monthly bills win over today's terms.
    const due = row?.dueAmount ?? rentTermsDueAmount(resolveRentTermsForMonth(lease, lease.rentRates, currentMonth));
    const paid = row?.paidAmount ?? 0;
    const remaining = Math.max(0, due - paid);
    const pastDue = remaining > 0 && isMonthPastDue(month, RENT_DUE_DAY, now);
    return [{
      id: lease.id, tenantName: lease.tenantName, propertyName: lease.propertyName, unitLabel: lease.unitLabel,
      rentStatus: row?.status ?? "UNPAID" as const,
      rentPastDue: pastDue, pastDueAmount: pastDue ? remaining : 0,
      selectedDueAmount: due, selectedPaidAmount: paid, overdueAmount: remaining,
    }];
  });
  const totalDue = payments.reduce((sum, payment) => sum + payment.selectedDueAmount, 0);
  const totalCollected = payments.reduce((sum, payment) => sum + payment.selectedPaidAmount, 0);
  return {
    payments,
    selectedMonth: month,
    totalDue,
    totalCollected,
    totalRemaining: payments.reduce((sum, payment) => sum + payment.overdueAmount, 0),
    collectionRate: collectionRatePercent(totalCollected, totalDue),
  };
}

// The dashboard's "rent due" list from the same ledger as the arrears report: every month
// past its deadline, including months nobody ever entered (those were missing before, so the
// tab showed 4 when dozens owed). Oldest first; `tenantCount` is how many tenants owe.
export function dashboardRentDueRows(leases: DashboardLease[], now = dhakaNow()) {
  const rows = leases.flatMap((lease) => {
    const ledger = buildRentLedger(lease.startDate, (month) => rentTermsDueAmount(resolveRentTermsForMonth(lease, lease.rentRates, month)), lease.payments, now, RENT_DUE_DAY);
    return pastDueEntries(ledger).map((entry) => ({
      id: entry.rentPaymentId ?? `due-${lease.id}-${entry.month}`,
      tenantLeaseId: lease.id,
      propertyId: lease.propertyId,
      month: entry.month,
      dueAmount: entry.dueAmount,
      paidAmount: entry.paidAmount,
      tenantName: lease.tenantName,
      propertyName: lease.propertyName,
      unitLabel: lease.unitLabel,
      amount: entry.gap,
      dueDate: entry.dueDate,
      overdue: true,
    }));
  }).sort((a, b) => a.month.localeCompare(b.month) || b.amount - a.amount);
  return { rows, tenantCount: new Set(rows.map((row) => row.tenantLeaseId)).size };
}
