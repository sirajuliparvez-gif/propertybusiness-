import { banglaSpellings } from "@/lib/bangla-spelling";
import { resolveListMonth } from "@/lib/list-month";
import { dashboardRentDueRows } from "@/lib/dashboard-ledger";
import { toLatinDigits } from "@/lib/latin-digits";
import { dashboardMonthKeys, dashboardFinancialBuckets, dashboardYearlyBuckets } from "@/lib/dashboard-period";
import { dhakaNow } from "@/lib/dhaka-time";
import { lettableUnitWhere, occupiedUnitWhere, vacantUnitWhere } from "@/lib/unit-scope";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { getRentPaidThrough, getRentTakenThisMonth } from "@/lib/rent-paid-through-data";
import { isIncome, isExpenseType } from "@/lib/finance-types";
import { getDashboardLedgerData } from "@/lib/dashboard-ledger-data";
import { isMonthPastDue, SALARY_DUE_DAY } from "@/lib/rent-ledger";
import { reportingMonthKey } from "@/lib/reporting-period";
import type { NavCounts } from "@/lib/nav-menu";

const DAYS_AHEAD = 7; // "expiring/due soon" window

function daysFromNow(days: number) {
  const d = dhakaNow();
  d.setDate(d.getDate() + days);
  return d;
}

function startOfDay(date: Date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function endOfDay(date: Date) {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

// Wrapped in React's per-request cache() since both the root layout (for the
// notification bell) and the dashboard page independently need this data —
// cache() dedupes identical calls within the same request into one DB round trip.
export const getActionRequiredData = cache(async function getActionRequiredData() {
  const now = dhakaNow();
  const today = dhakaNow();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const salaryPastDueNow = isMonthPastDue(currentMonth, SALARY_DUE_DAY, now);
  const todayStart = startOfDay(now);

  const lists = Promise.all([
    // Rent months past their deadline come from the same ledger as the arrears report.
    getDashboardLedgerData(),
    // Utility bills due soon or overdue (partly paid ones still owe the rest)
    prisma.utilityBill.findMany({
      where: {
        status: { in: ["UNPAID", "PARTIAL"] },
        dueDate: { lte: daysFromNow(DAYS_AHEAD) },
      },
      orderBy: { dueDate: "asc" },
      take: 20,
      include: {
        property: { select: { name: true } },
        tenantLease: { include: { tenant: { select: { name: true } } } },
      },
    }),
    // Downpayment balance exhausted (<=0) on active leases
    prisma.tenantLease.findMany({
      where: { status: "ACTIVE", currentDownpaymentBalance: { lte: 0 } },
      take: 20,
      include: {
        tenant: { select: { name: true } },
        unit: {
          include: { unitType: { include: { property: { select: { name: true } } } } },
        },
      },
    }),
    // Recorded salary months still owing something and already past the 15th. Fully
    // unpaid staff come from the employee-based query below: a PayrollRecord row
    // only exists once a payment has been recorded.
    prisma.payrollRecord.findMany({
      where: {
        status: { in: ["PARTIAL", "PENDING"] },
        month: salaryPastDueNow ? { lte: currentMonth } : { lt: currentMonth },
        employee: { status: "ACTIVE" },
      },
      take: 100,
      include: { employee: { include: { property: { select: { name: true } } } } },
    }),
    // Vacant units (no active tenant lease)
    prisma.unit.findMany({
      where: vacantUnitWhere,
      take: 20,
      include: { unitType: { include: { property: { select: { name: true } } } } },
    }),
    // Owner lease agreements expiring soon
    prisma.ownerLeaseAgreement.findMany({
      where: {
        status: "ACTIVE",
        endDate: { not: null, lte: daysFromNow(30) },
      },
      orderBy: { endDate: "asc" },
      take: 20,
      include: { property: { select: { name: true } } },
    }),
    // Tenant leases ending soon (renew or find a new tenant)
    prisma.tenantLease.findMany({
      where: {
        status: "ACTIVE",
        endDate: { not: null, lte: daysFromNow(30) },
      },
      orderBy: { endDate: "asc" },
      take: 20,
      include: {
        tenant: { select: { name: true } },
        unit: { include: { unitType: { include: { property: { select: { name: true } } } } } },
      },
    }),
    // Individual tenants missing NID (KYC incomplete)
    prisma.tenant.findMany({
      where: { type: "INDIVIDUAL", nidNumber: null },
      take: 20,
      select: { id: true, name: true },
    }),
    // Active tenant leases with no uploaded agreement document
    prisma.tenantLease.findMany({
      where: { status: "ACTIVE", documents: { none: {} } },
      take: 20,
      include: {
        tenant: { select: { name: true } },
        unit: { include: { unitType: { include: { property: { select: { name: true } } } } } },
      },
    }),
    // Active owner lease agreements with no uploaded document
    prisma.ownerLeaseAgreement.findMany({
      where: { status: "ACTIVE", documents: { none: {} } },
      take: 20,
      include: { property: { select: { name: true } } },
    }),
    // Hotel guests checking in today
    prisma.guestStay.findMany({
      where: {
        status: "RESERVED",
        checkInDate: { gte: startOfDay(today), lte: endOfDay(today) },
      },
      take: 20,
      include: {
        unit: { include: { unitType: { include: { property: { select: { name: true } } } } } },
      },
    }),
    // Hotel guests checking out today
    prisma.guestStay.findMany({
      where: {
        status: "CHECKED_IN",
        checkOutDate: { gte: startOfDay(today), lte: endOfDay(today) },
      },
      take: 20,
      include: {
        unit: { include: { unitType: { include: { property: { select: { name: true } } } } } },
      },
    }),
  ]);

  // Start the independent totals batch without waiting for the lists.
  // Second batch: what the first queries cannot see (rent months with no row at
  // all, staff nobody has paid yet) plus true totals, because each list above is
  // capped at 20 rows and the tab badges must show the real number.
  const utilityWhere = {
    status: { in: ["UNPAID" as const, "PARTIAL" as const] },
    dueDate: { lte: daysFromNow(DAYS_AHEAD) },
  };
  const totals = Promise.all([
    salaryPastDueNow
      ? prisma.employee.findMany({
          where: { status: "ACTIVE", payrollRecords: { none: { month: currentMonth } } },
          take: 100,
          include: { property: { select: { name: true } } },
        })
      : Promise.resolve([]),
    prisma.utilityBill.count({ where: utilityWhere }),
    prisma.unit.count({ where: vacantUnitWhere }),
    prisma.tenantLease.count({ where: { status: "ACTIVE", endDate: { not: null, lte: daysFromNow(30) } } }),
    prisma.ownerLeaseAgreement.count({
      where: { status: "ACTIVE", endDate: { not: null, lte: daysFromNow(30) } },
    }),
    prisma.tenant.count({ where: { type: "INDIVIDUAL", nidNumber: null } }),
    prisma.tenantLease.count({ where: { status: "ACTIVE", documents: { none: {} } } }),
    prisma.ownerLeaseAgreement.count({ where: { status: "ACTIVE", documents: { none: {} } } }),
  ]);

  const [listResults, totalResults] = await Promise.all([lists, totals]);
  const [
    unpaidEmployees,
    utilityCount,
    vacantCount,
    tenantExpiringCount,
    agreementExpiringCount,
    nidCount,
    tenantDocCount,
    ownerDocCount,
  ] = totalResults;

  const [
    ledgerData,
    utilityDue,
    downpaymentExhausted,
    payrollDue,
    vacantUnits,
    agreementsExpiring,
    tenantLeaseExpiring,
    missingTenantNid,
    tenantLeasesMissingAgreement,
    ownerAgreementsMissingDocument,
    guestCheckIns,
    guestCheckOuts,
  ] = listResults;

  const rentDueRows = dashboardRentDueRows(ledgerData.leases, now);
  return {
    counts: {
      rentDue: rentDueRows.tenantCount,
      utilityDue: utilityCount,
      payrollDue: payrollDue.filter((p) => Number(p.dueAmount ?? p.amountPaid) > Number(p.amountPaid)).length + unpaidEmployees.length,
      vacantUnits: vacantCount,
      agreementsExpiring: agreementExpiringCount,
      tenantLeaseExpiring: tenantExpiringCount,
      missingDocuments: nidCount + tenantDocCount + ownerDocCount,
    },
    // Oldest first, capped so the dashboard stays quick; the badge counts every tenant who owes.
    rentDue: rentDueRows.rows.slice(0, 30),
    utilityDue: utilityDue.map((u) => ({
      id: u.id,
      propertyId: u.propertyId,
      month: u.month,
      billAmount: Number(u.amount),
      paidAmount: Number(u.paidAmount),
      paidByCompany: u.paidByCompany,
      propertyName: u.property.name,
      tenantName: u.tenantLease?.tenant.name ?? null,
      type: u.type,
      amount: Number(u.amount) - Number(u.paidAmount),
      dueDate: u.dueDate,
      // A bill dated today is not late until tomorrow.
      overdue: u.dueDate < todayStart,
    })),
    downpaymentExhausted: downpaymentExhausted.map((t) => ({
      id: t.id,
      tenantName: t.tenant.name,
      propertyName: t.unit.unitType.property.name,
      unitLabel: t.unit.label,
      balance: Number(t.currentDownpaymentBalance),
    })),
    payrollDue: [
      ...payrollDue.map((p) => ({
        id: p.id,
        employeeId: p.employeeId,
        propertyId: p.employee.propertyId,
        month: p.month,
        employeeName: p.employee.name,
        // Company-level staff (no property) — same fallback label used across
        // the Staff pages, so this reads consistently everywhere.
        propertyName: p.employee.property?.name ?? "কোম্পানি স্টাফ",
        amount: Number(p.dueAmount ?? p.amountPaid) - Number(p.amountPaid),
        dueDate: p.dueDate,
        overdue: true,
      })).filter((payment) => payment.amount > 0),
      ...unpaidEmployees.map((e) => ({
        id: `emp-${e.id}`,
        employeeId: e.id,
        propertyId: e.propertyId,
        month: currentMonth,
        employeeName: e.name,
        propertyName: e.property?.name ?? "কোম্পানি স্টাফ",
        amount: Number(e.salaryAmount),
        dueDate: new Date(now.getFullYear(), now.getMonth(), SALARY_DUE_DAY),
        overdue: true,
      })),
    ],
    vacantUnits: vacantUnits.map((u) => ({
      id: u.id,
      unitLabel: u.label,
      propertyName: u.unitType.property.name,
      unitTypeLabel: u.unitType.label,
    })),
    agreementsExpiring: agreementsExpiring.map((a) => ({
      id: a.id,
      propertyName: a.property.name,
      endDate: a.endDate!,
    })),
    tenantLeaseExpiring: tenantLeaseExpiring.map((l) => ({
      id: l.id,
      tenantName: l.tenant.name,
      propertyName: l.unit.unitType.property.name,
      unitLabel: l.unit.label,
      endDate: l.endDate!,
    })),
    missingDocuments: [
      ...missingTenantNid.map((t) => ({
        id: `tenant-nid-${t.id}`,
        label: t.name,
        reason: "missingNid" as const,
      })),
      ...tenantLeasesMissingAgreement.map((l) => ({
        id: `lease-doc-${l.id}`,
        label: `${l.tenant.name} · ${l.unit.unitType.property.name}`,
        reason: "missingTenantAgreement" as const,
      })),
      ...ownerAgreementsMissingDocument.map((a) => ({
        id: `owner-doc-${a.id}`,
        label: a.property.name,
        reason: "missingOwnerAgreement" as const,
      })),
    ],
    guestCheckIns: guestCheckIns.map((g) => ({
      id: g.id,
      guestName: g.guestName,
      propertyName: g.unit.unitType.property.name,
      unitLabel: g.unit.label,
    })),
    guestCheckOuts: guestCheckOuts.map((g) => ({
      id: g.id,
      guestName: g.guestName,
      propertyName: g.unit.unitType.property.name,
      unitLabel: g.unit.label,
    })),
  };
});

export type ActionRequiredData = Awaited<ReturnType<typeof getActionRequiredData>>;

// ---- Financial analytics ----

const TRANSACTION_TYPE_TO_CATEGORY: Record<string, string> = {
  RENT_PAID_TO_OWNER: "ownerRent",
  DOWNPAYMENT_PAID_TO_OWNER: "ownerRent",
  PAYROLL_EXPENSE: "payroll",
  UTILITY_EXPENSE: "utility",
  MAINTENANCE_EXPENSE: "maintenance",
  DOWNPAYMENT_REFUND_TO_TENANT: "refund",
  GUEST_DEPOSIT_REFUND: "refund",
  OTHER: "other",
};

export async function getMonthlyFinancials(monthsBack = 12, requestedMonth?: string) {
  const scope = resolveListMonth(requestedMonth);
  const month = scope.selectedMonth ?? scope.currentMonth;
  const months = dashboardMonthKeys(month, monthsBack);
  const start = resolveListMonth(months[0]).start;
  const transactions = await prisma.transaction.findMany({
    where: { date: { gte: start } },
    select: { date: true, amount: true, type: true, utilityBill: { select: { type: true } } },
  });
  return dashboardFinancialBuckets(transactions.map((transaction) => ({
    ...transaction, amount: Number(transaction.amount), billType: transaction.utilityBill?.type,
  })), months);
}

export async function getYearlyFinancials(yearsBack = 3, requestedMonth?: string) {
  const scope = resolveListMonth(requestedMonth);
  const month = scope.selectedMonth ?? scope.currentMonth;
  const number = Number(month.slice(5));
  const monthly = await getMonthlyFinancials((yearsBack - 1) * 12 + number, month);
  return dashboardYearlyBuckets(monthly, month, yearsBack);
}

export async function getDashboardFinancials(month: string) {
  const monthNumber = Number(month.slice(5));
  // One history read supplies both charts, including all three calendar years
  // through the selected month and the latest twelve monthly points.
  const monthly = await getMonthlyFinancials(24 + monthNumber, month);
  return { monthly: monthly.slice(-12), yearly: dashboardYearlyBuckets(monthly, month) };
}

export async function getPropertyPerformance(selectedMonth?: string) {
  const properties = await prisma.property.findMany({
    where: { status: "ACTIVE" },
    select: {
      id: true,
      name: true,
      transactions: {
        select: { type: true, direction: true, amount: true, date: true, utilityBill: { select: { type: true } } },
      },
    },
  });

  const performance = properties.map((p) => {
    let income = 0;
    let expense = 0;
    const expenseByCategory: Record<string, number> = {};

    for (const tx of p.transactions) {
      if (selectedMonth && reportingMonthKey(tx.date) !== selectedMonth) continue;
      const amount = Number(tx.amount);
      if (isIncome(tx.type, tx.utilityBill?.type)) {
        income += amount;
      } else if (isExpenseType(tx.type)) {
        expense += amount;
        const category = TRANSACTION_TYPE_TO_CATEGORY[tx.type] ?? "other";
        expenseByCategory[category] = (expenseByCategory[category] ?? 0) + amount;
      }
    }

    const topExpenseCategory = Object.entries(expenseByCategory).sort((a, b) => b[1] - a[1])[0];

    return {
      id: p.id,
      name: p.name,
      income,
      expense,
      net: income - expense,
      topExpenseCategory: topExpenseCategory
        ? { category: topExpenseCategory[0], amount: topExpenseCategory[1] }
        : null,
      expenseByCategory,
    };
  });

  return performance.sort((a, b) => b.net - a.net);
}

// ---- Total outstanding (arrears already past due, across categories) ----

export async function getTotalOutstanding() {
  // Every component comes from the same source the matching page uses, so the
  // dashboard total can never disagree with the Rent, Utility Bills and Staff
  // pages: rent past the 10th (ledger-based), every bill still owing, and the
  // salary that is still unpaid.
  const [ledgerData, utilityAgg] = await Promise.all([
    getDashboardLedgerData(),
    prisma.utilityBill.aggregate({
      _sum: { amount: true, paidAmount: true },
      where: { status: { in: ["UNPAID", "PARTIAL"] } },
    }),
  ]);

  const rent = ledgerData.totals.totalPastDueRent;
  const utility = Number(utilityAgg._sum.amount ?? 0) - Number(utilityAgg._sum.paidAmount ?? 0);
  const payroll = ledgerData.totals.totalPastDuePayroll;
  // Part of `rent`: owed by tenants who have already left, shown on its own line.
  const rentDeparted = ledgerData.totals.departedPastDueRent;

  return { total: rent + utility + payroll, rent, rentDeparted, utility, payroll };
}

// ---- Occupancy ----

export async function getOccupancyStats() {
  const [totalUnits, occupiedUnits, checkedInGuests] = await Promise.all([
    prisma.unit.count({ where: lettableUnitWhere }),
    prisma.unit.count({ where: occupiedUnitWhere }),
    prisma.guestStay.count({ where: { status: "CHECKED_IN" } }),
  ]);

  return {
    totalUnits,
    occupiedUnits,
    occupancyRate: totalUnits > 0 ? Math.round((occupiedUnits / totalUnits) * 100) : 0,
    checkedInGuests,
  };
}

// ---- Cash flow forecast (next 30 days) ----

export async function getCashFlowForecast() {
  const now = dhakaNow();
  const { start: monthStart, end: monthEnd } = resolveListMonth(undefined, now);

  const [ledgerData, companyBillAgg, ownerRentPaid, ownerRentDue] = await Promise.all([
    getDashboardLedgerData(),
    // Only bills the company bears itself are a real outflow — tenant-billed
    // ones are reimbursed, a pass-through that nets to zero (see finance-types).
    prisma.utilityBill.aggregate({
      _sum: { amount: true, paidAmount: true },
      where: { status: { in: ["UNPAID", "PARTIAL"] }, paidByCompany: true },
    }),
    prisma.transaction.aggregate({
      _sum: { amount: true },
      where: { type: "RENT_PAID_TO_OWNER", date: { gte: monthStart, lt: monthEnd } },
    }),
    // Approximate owner rent obligation for the period, per active Property —
    // prefers the active agreement's fixedMonthlyRentAmount (whole-property
    // lease) over summing per-UnitType owner rent when both could apply.
    prisma.property.findMany({
      where: { status: "ACTIVE" },
      select: {
        unitTypes: {
          select: {
            ownerRentAmount: true,
            units: { select: { ownerRentAmount: true } },
          },
        },
        ownerLeaseAgreements: {
          where: { status: "ACTIVE" },
          take: 1,
          select: { fixedMonthlyRentAmount: true },
        },
      },
    }),
  ]);

  // Rent still to collect, from the ledger (recorded and unrecorded months alike).
  const incoming = ledgerData.totals.totalOverdueRent;
  const outgoingUtility =
    Number(companyBillAgg._sum.amount ?? 0) - Number(companyBillAgg._sum.paidAmount ?? 0);
  const outgoingPayroll = ledgerData.totals.totalOverduePayroll;
  const ownerRentTotal = ownerRentDue.reduce((sum, property) => {
    const fixedRent = property.ownerLeaseAgreements[0]?.fixedMonthlyRentAmount;
    if (fixedRent != null) return sum + Number(fixedRent);
    return (
      sum +
      property.unitTypes.reduce(
        (s, ut) =>
          s +
          ut.units.reduce(
            (us, u) => us + Number(u.ownerRentAmount ?? ut.ownerRentAmount ?? 0),
            0
          ),
        0
      )
    );
  }, 0);
  // Owner rent already paid this month is no longer a future outflow.
  const outgoingOwnerRent = Math.max(0, ownerRentTotal - Number(ownerRentPaid._sum.amount ?? 0));
  const outgoing = outgoingUtility + outgoingPayroll + outgoingOwnerRent;

  return {
    incoming,
    outgoing,
    net: incoming - outgoing,
    breakdown: {
      rentIncoming: incoming,
      utilityOutgoing: outgoingUtility,
      payrollOutgoing: outgoingPayroll,
      ownerRentOutgoing: outgoingOwnerRent,
    },
  };
}

// ---- Global search ----

export async function searchEverything(query: string) {
  if (!query || query.trim().length < 2) {
    return { properties: [], tenants: [], employees: [], vouchers: [] };
  }
  const q = query.trim();
  // "খ-2026-007", "2026-7" or a bare "7" also find an expense voucher by its number.
  const voucherNumber = toLatinDigits(q).match(/(?:(\d{4})\s*-\s*)?0*(\d{1,6})$/);

  const [properties, tenants, employees, vouchers] = await Promise.all([
    prisma.property.findMany({
      where: {
        status: "ACTIVE",
        OR: banglaSpellings(q).flatMap((term) => [
          { name: { contains: term, mode: "insensitive" as const } },
          { address: { contains: term, mode: "insensitive" as const } },
        ]),
      },
      take: 8,
      select: { id: true, name: true, address: true },
    }),
    prisma.tenant.findMany({
      where: {
        OR: [
          ...banglaSpellings(q).map((term) => ({ name: { contains: term, mode: "insensitive" as const } })),
          // Phone numbers are stored with English digits; ০১৭… should find them too.
          { contactInfo: { contains: toLatinDigits(q), mode: "insensitive" } },
        ],
      },
      take: 8,
      select: {
        id: true, name: true, contactInfo: true,
        // The shop they are in now (or were in last), so a result can open it.
        leases: {
          orderBy: [{ startDate: "desc" }],
          take: 3,
          select: {
            id: true, status: true,
            unit: { select: { label: true, unitType: { select: { property: { select: { name: true } } } } } },
          },
        },
      },
    }),
    prisma.employee.findMany({
      where: {
        OR: [
          ...banglaSpellings(q).map((term) => ({ name: { contains: term, mode: "insensitive" as const } })),
          { contactInfo: { contains: toLatinDigits(q), mode: "insensitive" } },
        ],
      },
      orderBy: [{ status: "asc" }, { name: "asc" }],
      take: 5,
      select: { id: true, name: true, role: true, status: true, property: { select: { name: true } } },
    }),
    prisma.expenseVoucher.findMany({
      where: {
        OR: [
          ...banglaSpellings(q).map((term) => ({ payeeName: { contains: term, mode: "insensitive" as const } })),
          { transaction: { notes: { contains: q, mode: "insensitive" } } },
          ...(voucherNumber ? [{ serial: Number(voucherNumber[2]), ...(voucherNumber[1] ? { year: Number(voucherNumber[1]) } : {}) }] : []),
        ],
      },
      orderBy: [{ year: "desc" }, { serial: "desc" }],
      take: 5,
      select: { id: true, year: true, serial: true, payeeName: true, transaction: { select: { amount: true, notes: true } } },
    }),
  ]);

  return {
    properties,
    employees: employees.map(({ property, ...employee }) => ({ ...employee, propertyName: property?.name ?? null })),
    vouchers: vouchers.map(({ transaction, ...voucher }) => ({ ...voucher, amount: Number(transaction.amount), notes: transaction.notes })),
    tenants: tenants.map(({ leases, ...tenant }) => {
      const lease = leases.find((row) => row.status === "ACTIVE") ?? leases[0] ?? null;
      return {
        ...tenant,
        leaseId: lease?.id ?? null,
        active: lease?.status === "ACTIVE",
        unitLabel: lease?.unit.label ?? null,
        propertyName: lease?.unit.unitType.property.name ?? null,
      };
    }),
  };
}

// "Take money": the shops being rented now whose tenant, phone or shop number matches.
export async function findRentPayers(query: string) {
  const q = query.trim();
  if (q.length < 1) return [];
  const terms = banglaSpellings(q);
  const leases = await prisma.tenantLease.findMany({
    where: {
      status: "ACTIVE",
      OR: [
        ...terms.map((term) => ({ tenant: { name: { contains: term, mode: "insensitive" as const } } })),
        { tenant: { contactInfo: { contains: toLatinDigits(q), mode: "insensitive" } } },
        { unit: { label: { contains: toLatinDigits(q), mode: "insensitive" } } },
        ...terms.map((term) => ({ unit: { unitType: { property: { name: { contains: term, mode: "insensitive" as const } } } } })),
      ],
    },
    orderBy: [{ tenant: { name: "asc" } }],
    take: 10,
    select: {
      id: true,
      tenant: { select: { name: true, contactInfo: true } },
      unit: { select: { label: true, unitType: { select: { property: { select: { name: true } } } } } },
    },
  });
  const leaseIds = leases.map((lease) => lease.id);
  const [paidThrough, rentTaken] = await Promise.all([getRentPaidThrough(leaseIds), getRentTakenThisMonth(leaseIds)]);
  return leases.map((lease) => ({
    leaseId: lease.id,
    tenantName: lease.tenant.name,
    contactInfo: lease.tenant.contactInfo,
    unitLabel: lease.unit.label,
    propertyName: lease.unit.unitType.property.name,
    // Set when nothing is left to pay: the month it is all paid up to.
    paidThrough: paidThrough[lease.id] ?? null,
    // Rent that came in this month, to ask before taking a second month's.
    rentTakenThisMonth: rentTaken[lease.id] ?? [],
  }));
}

// ---- Notification bell (topbar) ----
// Flattens the same ActionRequiredData used on the dashboard into one
// urgency-sorted list — single source of truth for both the in-app bell
// and (eventually) the Telegram notifications built from the same data.

export type NotificationItem = {
  id: string;
  title: string;
  // A key in the Dashboard messages; the bell translates it.
  subtitle: string;
  tone: "destructive" | "warning";
  href: string;
};

export function toNotificationList(data: ActionRequiredData): NotificationItem[] {
  const items: NotificationItem[] = [];

  for (const r of data.rentDue) {
    items.push({
      id: `rent-${r.id}`,
      title: `${r.tenantName} · ${r.propertyName}`,
      subtitle: r.overdue ? "bellRentOverdue" : "bellRentDueSoon",
      tone: r.overdue ? "destructive" : "warning",
      href: `/tenants/${r.tenantLeaseId}`,
    });
  }
  for (const u of data.utilityDue) {
    items.push({
      id: `utility-${u.id}`,
      title: u.propertyName,
      subtitle: u.overdue ? "bellUtilityOverdue" : "bellUtilityDueSoon",
      tone: u.overdue ? "destructive" : "warning",
      href: "/utility-bills",
    });
  }
  for (const d of data.downpaymentExhausted) {
    items.push({
      id: `dp-${d.id}`,
      title: `${d.tenantName} · ${d.propertyName}`,
      subtitle: "bellAdvanceExhausted",
      tone: "destructive",
      href: `/tenants/${d.id}`,
    });
  }
  for (const p of data.payrollDue) {
    items.push({
      id: `payroll-${p.id}`,
      title: `${p.employeeName} · ${p.propertyName}`,
      subtitle: p.overdue ? "bellPayrollOverdue" : "bellPayrollDueSoon",
      tone: p.overdue ? "destructive" : "warning",
      href: "/employees",
    });
  }
  for (const a of data.agreementsExpiring) {
    items.push({
      id: `oa-${a.id}`,
      title: a.propertyName,
      subtitle: "bellOwnerAgreementExpiring",
      tone: "warning",
      href: "/properties",
    });
  }
  for (const l of data.tenantLeaseExpiring) {
    items.push({
      id: `tl-${l.id}`,
      title: `${l.tenantName} · ${l.propertyName}`,
      subtitle: "bellTenantLeaseEnding",
      tone: "warning",
      href: `/tenants/${l.id}`,
    });
  }
  // Missing documents stay on the dashboard tab; 100+ of them buried the bell's money alerts.
  for (const g of data.guestCheckIns) {
    items.push({
      id: `in-${g.id}`,
      title: `${g.guestName} · ${g.propertyName}`,
      subtitle: "bellCheckingIn",
      tone: "warning",
      href: "/guest-stays",
    });
  }
  for (const g of data.guestCheckOuts) {
    items.push({
      id: `out-${g.id}`,
      title: `${g.guestName} · ${g.propertyName}`,
      subtitle: "bellCheckingOut",
      tone: "warning",
      href: "/guest-stays",
    });
  }

  return items.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "destructive" ? -1 : 1));
}

// The three numbers shown beside the menu items (see nav-menu.ts). Shares the request-scoped
// query above, so the menu costs no extra database calls; null if it fails, so the menu still shows.
export async function getNavCounts(): Promise<NavCounts | null> {
  try {
    const { counts } = await getActionRequiredData();
    return { rentDue: counts.rentDue, utilityDue: counts.utilityDue, vacantUnits: counts.vacantUnits };
  } catch {
    return null;
  }
}
