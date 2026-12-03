import { getTotalOutstanding } from "@/lib/dashboard-data";
import { addMonthsToMonthStr } from "@/lib/rent-balances";
import { resolveListMonth } from "@/lib/list-month";
import { getMonthlyRentReport } from "@/lib/monthly-rent-report-data";
import { summarizeOwnerReport } from "@/lib/owner-report";
import { buildOwnerShopReport } from "@/lib/owner-shop-report";
import { prisma } from "@/lib/prisma";
import { getAllTenantsData } from "@/lib/tenants-data";

const TREND_MONTHS = 6;

export async function getOwnerReport(requestedMonth?: string) {
  const scope = resolveListMonth(requestedMonth);
  const month = scope.selectedMonth ?? scope.currentMonth;
  const months = Array.from({ length: TREND_MONTHS }, (_, i) => addMonthsToMonthStr(month, i - TREND_MONTHS + 1));
  const monthEnd = resolveListMonth(month).end;
  const [transactions, rent, outstanding, tenantData, first, units, bills] = await Promise.all([
    prisma.transaction.findMany({
      where: { date: { gte: resolveListMonth(months[0]).start, lt: monthEnd } },
      select: {
        type: true, amount: true, date: true, propertyId: true, unitId: true, tenantLeaseId: true, notes: true,
        property: { select: { name: true } }, utilityBill: { select: { type: true, tenantLeaseId: true } },
        rentPayment: { select: { tenantLeaseId: true } }, unit: { select: { label: true } },
        payrollRecord: { select: { employee: { select: { name: true } } } },
      },
    }),
    getMonthlyRentReport(month),
    getTotalOutstanding(),
    getAllTenantsData(),
    prisma.transaction.findFirst({ orderBy: { date: "asc" }, select: { date: true } }),
    prisma.unit.findMany({
      where: { unitType: { property: { deletedAt: null } } },
      select: {
        id: true, label: true, status: true, createdAt: true, tenantDefaultNightlyRateAmount: true,
        unitType: { select: { tenantDefaultNightlyRateAmount: true, property: { select: { id: true, name: true } } } },
        tenantLeases: { select: { id: true, status: true, tenantId: true, tenant: { select: { name: true } } } },
      },
    }),
    prisma.utilityBill.findMany({
      where: { month, paidByCompany: false },
      select: { tenantLeaseId: true, unitId: true, amount: true, paidAmount: true },
    }),
  ]);

  const summary = summarizeOwnerReport(transactions.map((t) => ({
    type: t.type, amount: Number(t.amount), date: t.date, propertyId: t.propertyId,
    propertyName: t.property?.name ?? null, billType: t.utilityBill?.type ?? null,
  })), months);

  // One line per tenant and market, however many shops they hold there.
  const owing = new Map<string, { name: string; property: string; units: string[]; amount: number }>();
  for (const tenant of tenantData.tenants) {
    if (tenant.leaseStatus !== "ACTIVE" || tenant.pastDueAmount <= 0) continue;
    const key = `${tenant.tenantId}|${tenant.propertyId}`;
    const row = owing.get(key) ?? { name: tenant.tenantName, property: tenant.propertyName, units: [], amount: 0 };
    row.units.push(tenant.unitLabel);
    row.amount = Math.round((row.amount + tenant.pastDueAmount) * 100) / 100;
    owing.set(key, row);
  }

  // Months that can be chosen: from the first money recorded up to now.
  const options: string[] = [];
  const oldest = first ? resolveListMonth(undefined, new Date(first.date.getTime() + 6 * 3_600_000)).currentMonth : scope.currentMonth;
  for (let key = scope.currentMonth; key >= oldest && options.length < 36; key = addMonthsToMonthStr(key, -1)) options.push(key);
  if (!options.includes(month)) options.push(month);

  const marketDetails = buildOwnerShopReport({
    month,
    units: units.map((unit) => ({
      id: unit.id, label: unit.label,
      propertyId: unit.unitType.property.id, propertyName: unit.unitType.property.name,
      canBeVacant: unit.status === "ACTIVE" && unit.createdAt < monthEnd &&
        unit.tenantDefaultNightlyRateAmount == null && unit.unitType.tenantDefaultNightlyRateAmount == null,
      leases: unit.tenantLeases.map((lease) => ({
        id: lease.id, tenantName: lease.tenant.name,
        // A tenant who only got a new agreement for the same shop has not left it.
        left: lease.status !== "ACTIVE" && !unit.tenantLeases.some((other) => other.status === "ACTIVE" && other.tenantId === lease.tenantId),
      })),
    })),
    rentRows: rent.rows,
    olderDue: new Map(tenantData.tenants.map((tenant) => [tenant.id, tenant.paymentProgress.reduce((sum, entry) =>
      entry.month < month ? sum + Math.max(0, Math.round((entry.dueAmount - entry.paidAmount) * 100)) : sum, 0) / 100])),
    bills: bills.map((bill) => ({ leaseId: bill.tenantLeaseId, unitId: bill.unitId, remaining: Number(bill.amount) - Number(bill.paidAmount) })),
    transactions: transactions.map((t) => ({
      type: t.type, amount: Number(t.amount), date: t.date, propertyId: t.propertyId, unitId: t.unitId,
      leaseId: t.rentPayment?.tenantLeaseId ?? t.tenantLeaseId ?? t.utilityBill?.tenantLeaseId ?? null,
      billType: t.utilityBill?.type ?? null,
      detail: [t.unit?.label, t.payrollRecord?.employee.name, t.notes].filter(Boolean).join(" · "),
    })),
  });

  return {
    ...summary,
    marketDetails,
    isCurrentMonth: month === scope.currentMonth,
    monthOptions: options,
    previousProfit: months[months.length - 2] >= oldest ? summary.trend[summary.trend.length - 2].profit : null,
    trend: summary.trend.filter((point) => point.month >= oldest || point.month === month),
    rent: rent.totals,
    outstanding,
    topOwing: [...owing.values()].sort((a, b) => b.amount - a.amount),
  };
}

export type OwnerReport = Awaited<ReturnType<typeof getOwnerReport>>;
