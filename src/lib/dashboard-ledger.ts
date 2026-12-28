import { dhakaNow, dhakaMonthKey, dhakaISO } from "@/lib/dhaka-time";
import { buildRentLedger, overdueEntries, pastDueEntries, totalOverdue, totalPastDue, isMonthPastDue, RENT_DUE_DAY, SALARY_DUE_DAY, LEDGER_START_MONTH, type ExistingRentPaymentRow } from "@/lib/rent-ledger";
import { collectionRatePercent } from "@/lib/collection-rate";
import { paymentMonthRange, previousPaymentMonth } from "@/lib/payment-month";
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
  // The day a staff member was let go: nothing is added after that month, but what they are still
  // owed stays owed.
  leftOn?: Date | null;
};

export type FormerStaff = DashboardEmployee & { id: string; name: string; propertyId: string | null; propertyName: string | null; leftOn: Date };

const salaryLedger = (employee: DashboardEmployee, now: Date) =>
  buildRentLedger(employee.joinedAt, employee.salaryAmount, employee.payments, employee.leftOn ?? now, SALARY_DUE_DAY, now);

// Every month still unpaid and past its deadline for staff who have left, for the dashboard's list.
export function formerStaffDueRows(staff: FormerStaff[], now = dhakaNow()) {
  return staff.flatMap((employee) => overdueEntries(salaryLedger(employee, now))
    .filter((entry) => isMonthPastDue(entry.month, SALARY_DUE_DAY, now))
    .map((entry) => ({
      id: `former-${employee.id}-${entry.month}`,
      employeeId: employee.id, employeeName: employee.name,
      propertyId: employee.propertyId, propertyName: employee.propertyName,
      month: entry.month, amount: entry.gap, dueDate: entry.dueDate,
    })));
}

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

// How many tenancies the arrears page lists: rent still owed for a month before this one, tenants who
// have left included. Same rule as buildRentArrearsReport, from the rows the dashboard already reads.
export function rentArrearsCount(leases: (Omit<DepartedLease, "endedAt"> & { endedAt?: Date | null })[], now = dhakaNow()) {
  const lastMonth = previousPaymentMonth(dhakaMonthKey(now));
  return leases.filter((lease) => {
    if (lease.payments.some((payment) => payment.month <= lastMonth && payment.dueAmount > payment.paidAmount)) return true;
    // Left on a day nobody wrote down: only the months written count.
    if (lease.endedAt === null) return false;
    const startMonth = dhakaISO(lease.startDate).slice(0, 7);
    const endMonth = lease.endedAt ? dhakaISO(lease.endedAt).slice(0, 7) : lastMonth;
    const from = startMonth > LEDGER_START_MONTH ? startMonth : LEDGER_START_MONTH;
    const to = endMonth < lastMonth ? endMonth : lastMonth;
    if (from > to) return false;
    const written = new Set(lease.payments.map((payment) => payment.month));
    return paymentMonthRange(from, to, 600).some((month) =>
      !written.has(month) && rentTermsDueAmount(resolveRentTermsForMonth(lease, lease.rentRates, month)) > 0);
  }).length;
}

export function dashboardLedgerTotals(leases: DashboardLease[], employees: DashboardEmployee[], now = dhakaNow(), departedLeases: DepartedLease[] = []) {
  const departed = departedLeaseDue(departedLeases, now);
  let totalPastDueRent = departed.pastDue;
  let totalOverdueRent = departed.overdue;
  for (const lease of leases) {
    const ledger = buildRentLedger(lease.startDate, (month) => rentTermsDueAmount(resolveRentTermsForMonth(lease, lease.rentRates, month)), lease.payments, now, RENT_DUE_DAY, now);
    totalPastDueRent += totalPastDue(ledger);
    totalOverdueRent += totalOverdue(ledger);
  }
  let totalPastDuePayroll = 0;
  let totalOverduePayroll = 0;
  for (const employee of employees) {
    const ledger = salaryLedger(employee, now);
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
    const ledger = buildRentLedger(lease.startDate, (month) => rentTermsDueAmount(resolveRentTermsForMonth(lease, lease.rentRates, month)), lease.payments, now, RENT_DUE_DAY, now);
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

// One line per tenant and shop instead of one per month: the total owed, how many months, and the
// oldest of them (the one to collect first). Longest waiting first.
export function groupRentDueRows(rows: ReturnType<typeof dashboardRentDueRows>["rows"]) {
  const groups = new Map<string, (typeof rows)[number] & { lastMonth: string; monthCount: number }>();
  for (const row of rows) {
    const group = groups.get(row.tenantLeaseId);
    if (!group) {
      groups.set(row.tenantLeaseId, { ...row, lastMonth: row.month, monthCount: 1 });
      continue;
    }
    group.amount += row.amount;
    group.monthCount += 1;
    if (row.month < group.month) Object.assign(group, { id: row.id, month: row.month, dueDate: row.dueDate, dueAmount: row.dueAmount, paidAmount: row.paidAmount });
    if (row.month > group.lastMonth) group.lastMonth = row.month;
  }
  return [...groups.values()].sort((a, b) => a.month.localeCompare(b.month) || b.amount - a.amount);
}
