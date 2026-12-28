import { splitRentCash } from "@/lib/rent-cash";
import { getBillCash, getRentReceipts } from "@/lib/rent-cash-data";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { dhakaNow } from "@/lib/dhaka-time";
import { numericRentRates } from "@/lib/rent-terms";
import { dashboardLedgerTotals, dashboardRentCollection, type DashboardLease, type DashboardEmployee, type DepartedLease, type FormerStaff } from "@/lib/dashboard-ledger";
import { LEDGER_START_MONTH } from "@/lib/rent-ledger";

// The first day of the ledger's first month, Bangladesh time (UTC+6), for move-out filters.
const LEDGER_START_DATE = new Date(`${LEDGER_START_MONTH}-01T00:00:00+06:00`);

// One request-scoped read shared by outstanding balances, forecasts and the
// mobile rent summary. Active accounts, plus rent still owed by tenants who moved out and
// salary still owed to staff who left.
export const getDashboardLedgerData = cache(async function getDashboardLedgerData() {
  const [leaseRows, departedRows, employeeRows] = await Promise.all([
    prisma.tenantLease.findMany({
      where: { status: "ACTIVE", unit: { unitType: { property: { deletedAt: null } } } },
      select: {
        id: true, startDate: true, monthlyRentAmount: true, serviceChargeType: true, serviceChargeValue: true,
        tenant: { select: { name: true } },
        unit: { select: { label: true, unitType: { select: { propertyId: true, property: { select: { name: true } } } } } },
        rentRates: { orderBy: { effectiveMonth: "asc" } },
        rentPayments: { select: { id: true, month: true, dueDate: true, dueAmount: true, paidAmount: true, status: true, paidAt: true } },
      },
    }),
    // Tenants who have moved out and may still owe rent (see departedLeaseDue): rent written down
    // as unpaid, or a move-out inside the ledger's months.
    prisma.tenantLease.findMany({
      where: {
        status: { not: "ACTIVE" },
        unit: { unitType: { property: { deletedAt: null } } },
        OR: [
          { rentPayments: { some: { status: { in: ["UNPAID", "PARTIAL"] } } } },
          { movedOutAt: { gte: LEDGER_START_DATE } },
          { movedOutAt: null, endDate: { gte: LEDGER_START_DATE } },
        ],
      },
      select: {
        startDate: true, movedOutAt: true, endDate: true, monthlyRentAmount: true, serviceChargeType: true, serviceChargeValue: true,
        rentRates: { orderBy: { effectiveMonth: "asc" } },
        rentPayments: { select: { id: true, month: true, dueDate: true, dueAmount: true, paidAmount: true, status: true, paidAt: true } },
      },
    }),
    prisma.employee.findMany({
      // Staff who have left are still owed whatever was unpaid up to the month they left.
      where: { status: { in: ["ACTIVE", "TERMINATED"] } },
      select: {
        id: true, name: true, status: true, terminatedAt: true, propertyId: true, property: { select: { name: true } },
        joinedAt: true, salaryAmount: true,
        payrollRecords: { select: { id: true, month: true, dueDate: true, dueAmount: true, amountPaid: true, status: true, paidAt: true } },
      },
    }),
  ]);
  const leases: DashboardLease[] = leaseRows.map((lease) => ({
    id: lease.id, propertyId: lease.unit.unitType.propertyId, startDate: lease.startDate, tenantName: lease.tenant.name,
    propertyName: lease.unit.unitType.property.name, unitLabel: lease.unit.label,
    monthlyRentAmount: Number(lease.monthlyRentAmount), serviceChargeType: lease.serviceChargeType,
    serviceChargeValue: lease.serviceChargeValue == null ? null : Number(lease.serviceChargeValue),
    rentRates: numericRentRates(lease.rentRates),
    payments: lease.rentPayments.map((payment) => ({ ...payment, dueAmount: Number(payment.dueAmount), paidAmount: Number(payment.paidAmount) })),
  }));
  const employees: DashboardEmployee[] = employeeRows.map((employee) => ({
    joinedAt: employee.joinedAt, salaryAmount: Number(employee.salaryAmount),
    leftOn: employee.status === "ACTIVE" ? null : employee.terminatedAt,
    payments: employee.payrollRecords.map((payment) => ({
      id: payment.id, month: payment.month, dueDate: payment.dueDate, paidAt: payment.paidAt,
      dueAmount: Number(payment.dueAmount ?? payment.amountPaid), paidAmount: Number(payment.amountPaid),
      status: payment.status === "PENDING" ? "UNPAID" : payment.status,
    })),
  }));
  const departed: DepartedLease[] = departedRows.map((lease) => ({
    startDate: lease.startDate, endedAt: lease.movedOutAt ?? lease.endDate,
    monthlyRentAmount: Number(lease.monthlyRentAmount), serviceChargeType: lease.serviceChargeType,
    serviceChargeValue: lease.serviceChargeValue == null ? null : Number(lease.serviceChargeValue),
    rentRates: numericRentRates(lease.rentRates),
    payments: lease.rentPayments.map((payment) => ({ ...payment, dueAmount: Number(payment.dueAmount), paidAmount: Number(payment.paidAmount) })),
  }));
  const formerStaff: FormerStaff[] = employeeRows.flatMap((employee, index) => {
    const { leftOn } = employees[index];
    return leftOn ? [{ ...employees[index], leftOn, id: employee.id, name: employee.name, propertyId: employee.propertyId, propertyName: employee.property?.name ?? null }] : [];
  });
  return { leases, departed, formerStaff, totals: dashboardLedgerTotals(leases, employees, dhakaNow(), departed) };
});

export async function getDashboardRentCollection(month: string) {
  const { leases } = await getDashboardLedgerData();
  // `cash` is what arrived in the month, as on the rent page.
  const [receipts, billCash] = await Promise.all([getRentReceipts(month), getBillCash(month)]);
  return { ...dashboardRentCollection(leases, month, dhakaNow()), cash: splitRentCash(receipts, month), billCash };
}
