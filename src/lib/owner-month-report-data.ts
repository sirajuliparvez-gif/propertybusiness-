import { dhakaMonthKey, dhakaNow } from "@/lib/dhaka-time";
import { resolveListMonth } from "@/lib/list-month";
import { getMarketOwnerRent } from "@/lib/market-owner-rent-data";
import { getMonthlyRentReport } from "@/lib/monthly-rent-report-data";
import { getMonthlySalaryReport } from "@/lib/monthly-salary-report-data";
import { ownerMonthCash, ownerMonthResult, rentGrid, type RentOfMonth } from "@/lib/owner-month-report";
import { isPaymentMonth, paymentMonthRange, previousPaymentMonth } from "@/lib/payment-month";
import { prisma } from "@/lib/prisma";
import { getRentArrearsReport } from "@/lib/rent-arrears-report-data";
import { getRentReceipts } from "@/lib/rent-cash-data";
import { LEDGER_START_MONTH } from "@/lib/rent-ledger";
import { OUR_BILL_SHARE } from "@/lib/utility-office";

const cents = (amounts: number[]) => amounts.reduce((sum, amount) => sum + Math.round(amount * 100), 0) / 100;

// Only months the accounts cover: before them, what was due to the market owners and staff is unknown.
function reportMonths(requested?: string) {
  const current = dhakaMonthKey(dhakaNow());
  const months = current >= LEDGER_START_MONTH ? paymentMonthRange(LEDGER_START_MONTH, current, 600).reverse() : [current];
  const wanted = requested?.trim();
  const month = isPaymentMonth(wanted) && months.includes(wanted) ? wanted : current;
  return { month, months, isCurrentMonth: month === current };
}

// Leases whose tenant has given up the shop; one who only got a new agreement for it has not left.
async function leftLeases(leaseIds: string[]) {
  const leases = await prisma.tenantLease.findMany({
    where: { id: { in: leaseIds }, status: { not: "ACTIVE" } },
    select: { id: true, tenantId: true, unit: { select: { tenantLeases: { where: { status: "ACTIVE" }, select: { tenantId: true } } } } },
  });
  return new Set(leases.filter((lease) => !lease.unit.tenantLeases.some((other) => other.tenantId === lease.tenantId)).map((lease) => lease.id));
}

async function withLeft(entries: Omit<RentOfMonth, "left">[]): Promise<RentOfMonth[]> {
  const left = await leftLeases([...new Set(entries.map((entry) => entry.leaseId))]);
  return entries.map((entry) => ({ ...entry, left: left.has(entry.leaseId) }));
}

// Rent of every month up to `month` that is unpaid today.
async function unpaidRent(month: string) {
  const [arrears, own] = await Promise.all([getRentArrearsReport({ to: previousPaymentMonth(month) }), getMonthlyRentReport(month)]);
  return withLeft([
    // The arrears report falls back to its own range when nothing is that old, so later months are cut here.
    ...arrears.rows.flatMap((tenant) => tenant.months.filter((entry) => entry.month < month).map((entry) => ({
      leaseId: tenant.id, unit: tenant.unitLabel, tenant: tenant.tenantName,
      propertyId: tenant.propertyId, propertyName: tenant.propertyName, month: entry.month, amount: entry.remaining,
    }))),
    ...own.rows.map((row) => ({
      leaseId: row.id, unit: row.unitLabel, tenant: row.tenantName,
      propertyId: row.propertyId ?? "", propertyName: row.propertyName, month, amount: row.remaining,
    })),
  ]);
}

export async function getOwnerMonthReport(requestedMonth?: string) {
  const { month, months, isCurrentMonth } = reportMonths(requestedMonth);
  const { start, end } = resolveListMonth(month);
  const [transactions, markets, landlords, salary, unpaid, ownBills] = await Promise.all([
    prisma.transaction.findMany({
      where: { date: { gte: start, lt: end } },
      select: { type: true, direction: true, method: true, amount: true, propertyId: true, utilityBillId: true, utilityBill: { select: { type: true } } },
    }),
    prisma.property.findMany({ select: { id: true, name: true } }),
    getMarketOwnerRent(month),
    getMonthlySalaryReport(month),
    unpaidRent(month),
    // Bills of the month the company pays itself.
    prisma.utilityBill.findMany({ where: { month, paidByCompany: true }, select: { amount: true, paidAmount: true } }),
  ]);
  const entries = transactions.map((entry) => ({
    type: entry.type, billType: entry.utilityBill?.type ?? null, propertyId: entry.propertyId,
    amount: Number(entry.amount), incoming: entry.direction === "INCOMING",
    // Our part of a tenant's bill is a cost, but its money only moves with the office's bill.
    moved: !(entry.type === OUR_BILL_SHARE.type && entry.method === null && entry.utilityBillId !== null),
  }));
  const owing = rentGrid(unpaid, "biggest");
  const toPay = {
    landlords: cents(landlords.rows.map((row) => row.left)),
    salary: cents(salary.rows.map((row) => row.remaining)),
    bills: cents(ownBills.map((bill) => Math.max(0, Number(bill.amount) - Number(bill.paidAmount)))),
  };
  return {
    month, months, isCurrentMonth,
    result: ownerMonthResult({
      entries, markets,
      landlords: landlords.rows.map((row) => ({ propertyId: row.propertyId, due: row.due, paid: row.paid })),
      salaries: salary.rows.map((row) => ({ propertyId: row.propertyId, due: row.due, paid: row.paid })),
    }),
    owing,
    toGet: {
      thisMonth: cents(unpaid.filter((entry) => entry.month === month).map((entry) => entry.amount)),
      earlier: cents(unpaid.filter((entry) => entry.month < month).map((entry) => entry.amount)),
      total: cents(owing.map((market) => market.total)),
    },
    toPay: { ...toPay, total: cents(Object.values(toPay)) },
    cash: ownerMonthCash(entries.filter((entry) => entry.moved)),
  };
}

// Who paid in the month, and which month's rent it was.
export async function getMonthRentPaid(requestedMonth?: string) {
  const { month, months } = reportMonths(requestedMonth);
  const receipts = await getRentReceipts(month);
  const markets = rentGrid(await withLeft(receipts.map((row) => ({
    leaseId: row.leaseId, unit: row.unitLabel, tenant: row.tenantName,
    propertyId: row.propertyId, propertyName: row.propertyName, month: row.forMonth, amount: row.amount,
  }))), "shop");
  return { month, months, markets, total: cents(markets.map((market) => market.total)) };
}
