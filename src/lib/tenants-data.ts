import { joinMethods } from "@/lib/payment-method";
import { resolveListMonth } from "@/lib/list-month";
import { meterNames } from "@/lib/meter-names";
import { sortByUnitLabel } from "@/lib/unit-label-key";
import { cache } from "react";
import { dhakaNow, dhakaMonthKey, dhakaISO } from "@/lib/dhaka-time";
import { prisma } from "@/lib/prisma";
import { getRentPaidThrough } from "@/lib/rent-paid-through-data";
import { computeServiceChargeAmount } from "@/lib/service-charge";
import { isBillReady } from "@/lib/rent-bill-ready";
import { attachElectricityConsumption } from "@/lib/electricity-consumption";
import { serializeUtilityBillDefaults } from "@/lib/utility-bill-defaults";
import {
  buildRentLedger,
  overdueEntries,
  pastDueEntries,
  totalOverdue,
  totalPastDue,
  isMonthPastDue,
  LEDGER_START_MONTH,
  RENT_DUE_DAY,
} from "@/lib/rent-ledger";
import { splitUtilityBillTransactions } from "@/lib/utility-bill-split";
import { paymentMonthRange, resolveRentCollectionMonth } from "@/lib/payment-month";
import { collectionRatePercent } from "@/lib/collection-rate";
import { splitRentCash } from "@/lib/rent-cash";
import { getBillCash, getRentReceipts } from "@/lib/rent-cash-data";
import { numericRentRates, rentTermsDueAmount, resolveRentTermsForMonth } from "@/lib/rent-terms";
import { onTimeSummary } from "@/lib/payment-progress";
import { leaseFallbackTerms, leaseStartedBy } from "@/lib/rent-balances";

// The edges of this month by Bangladesh time, whatever clock the server keeps.
function monthRange(now: Date) {
  const { start, end } = resolveListMonth(dhakaMonthKey(now), now);
  return { monthStart: start, monthEnd: end };
}

export const getAllTenantsData = cache(async function getAllTenantsData() {
  const now = dhakaNow();
  const { monthStart, monthEnd } = monthRange(now);

  const [properties, collected] = await Promise.all([
    prisma.property.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        utilityBills: {
          orderBy: { dueDate: "desc" },
          select: { unitId: true, status: true, paidByCompany: true },
        },
        unitTypes: {
          select: {
            label: true,
            tenantDefaultRentAmount: true,
            tenantDefaultDownpaymentAmount: true,
            units: {
              orderBy: { label: "asc" },
              select: {
                id: true,
                label: true,
                status: true,
                tenantDefaultRentAmount: true,
                tenantDefaultDownpaymentAmount: true,
                tenantLeases: {
                  orderBy: { startDate: "desc" },
                  select: {
                    id: true,
                    status: true,
                    monthlyRentAmount: true,
                    currentDownpaymentBalance: true,
                    serviceChargeType: true,
                    serviceChargeValue: true,
                    rentRates: { orderBy: { effectiveMonth: "asc" } },
                    startDate: true,
                    movedOutAt: true,
                    endDate: true,
                    tenantId: true,
                    tenant: { select: { name: true, contactInfo: true } },
                    // Every recorded month, not just the latest — overdueAmount
                    // below needs the full history to sum arrears correctly
                    // (see rent-ledger.ts for why a missing month isn't "no
                    // rent due", it's "nobody recorded it yet").
                    rentPayments: {
                      orderBy: { dueDate: "desc" },
                      select: {
                        id: true,
                        month: true,
                        status: true,
                        dueAmount: true,
                        paidAmount: true,
                        dueDate: true,
                        paidAt: true,
                        transactions: {
                          orderBy: { date: "desc" },
                          select: { method: true },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    }),
    // "Collected this month" is real cash movement only — mirrors the
    // per-property page's collectedIncome, which also excludes downpayment
    // adjustments (no Transaction is ever created for those, by design).
    prisma.transaction.aggregate({
      where: {
        type: "RENT_RECEIVED_FROM_TENANT",
        direction: "INCOMING",
        date: { gte: monthStart, lt: monthEnd },
      },
      _sum: { amount: true },
    }),
  ]);

  const tenants = properties.flatMap((p) => {
    // Same "first hit per unitId wins" logic as properties-data.ts's
    // per-property version — utilityBills is already ordered dueDate desc.
    const latestUtilityBillStatusByUnitId = new Map<string, "PAID" | "UNPAID" | "PARTIAL">();
    for (const b of p.utilityBills) {
      // Company-paid bills (water) are never the tenant's to settle, so they
      // must not stand in for the bill the tenant actually owes.
      if (b.unitId && !b.paidByCompany && !latestUtilityBillStatusByUnitId.has(b.unitId)) {
        latestUtilityBillStatusByUnitId.set(b.unitId, b.status);
      }
    }

    return sortByUnitLabel(p.unitTypes.flatMap((ut) =>
      ut.units.flatMap((u) =>
        u.tenantLeases.map((tl) => {
          // Ended leases stop owing rent the day they left — building the
          // ledger up to "now" for a vacated tenant would invent phantom
          // overdue months for the period after they were gone.
          const asOf = tl.status === "ACTIVE" ? dhakaNow() : (tl.movedOutAt ?? tl.endDate ?? dhakaNow());
          const fallbackTerms = {
            monthlyRentAmount: Number(tl.monthlyRentAmount),
            serviceChargeType: tl.serviceChargeType,
            serviceChargeValue: tl.serviceChargeValue != null ? Number(tl.serviceChargeValue) : null,
          };
          const rentRates = numericRentRates(tl.rentRates);
          const currentTerms = resolveRentTermsForMonth(fallbackTerms, rentRates, dhakaMonthKey(now));
          const serviceChargeAmount = computeServiceChargeAmount(
            currentTerms.monthlyRentAmount,
            currentTerms.serviceChargeType,
            currentTerms.serviceChargeValue
          );
          // "Rent due" is rent + service charge bundled as one figure — the
          // ledger (and everything derived from it: overdue amount, PAID/
          // UNPAID status) tracks that combined total, not rent alone.
          const ledger = buildRentLedger(
            tl.startDate,
            (month) => rentTermsDueAmount(resolveRentTermsForMonth(fallbackTerms, rentRates, month)),
            tl.rentPayments.map((rp) => ({
              id: rp.id,
              month: rp.month,
              dueDate: rp.dueDate,
              dueAmount: Number(rp.dueAmount),
              paidAmount: Number(rp.paidAmount),
              status: rp.status,
              paidAt: rp.paidAt,
              method: joinMethods(rp.transactions.map((entry) => entry.method)),
            })),
            asOf,
            RENT_DUE_DAY
          );
          const overdue = overdueEntries(ledger);
          const overdueAmount = tl.status === "ACTIVE" ? totalOverdue(ledger) : 0;
          const pastDueAmount = tl.status === "ACTIVE" ? totalPastDue(ledger) : 0;
          // Rent still not recorded as received for someone who has left. The ledger above already
          // ends at the move-out month, which is how the Rent arrears report counts it too.
          const formerDueAmount = tl.status === "ACTIVE" ? 0 : totalOverdue(ledger);
          // The current month's own entry (real row or synthesized) — still
          // what the status pill/date columns show, now guaranteed to exist
          // instead of silently falling back to a stale older row.
          const currentEntry = ledger[ledger.length - 1] ?? null;
          return {
            id: tl.id,
            tenantId: tl.tenantId,
            tenantName: tl.tenant.name,
            contactInfo: tl.tenant.contactInfo,
            propertyId: p.id,
            propertyName: p.name,
            unitLabel: u.label,
            monthlyRentAmount: currentTerms.monthlyRentAmount,
            currentDownpaymentBalance: Number(tl.currentDownpaymentBalance),
            serviceChargeType: currentTerms.serviceChargeType,
            serviceChargeValue: currentTerms.serviceChargeValue,
            serviceChargeAmount,
            rentRates,
            leaseStatus: tl.status,
            rentStatus: tl.status === "ACTIVE" ? (currentEntry?.status ?? null) : null,
            overdueAmount,
            overdueMonths: tl.status === "ACTIVE" ? overdue : [],
            paymentProgress: ledger.map((entry) => ({
              month: entry.month,
              dueAmount: entry.dueAmount,
              paidAmount: entry.paidAmount,
            })),
            pastDueAmount,
            pastDueMonthsCount: tl.status === "ACTIVE" ? pastDueEntries(ledger).length : 0,
            rentPastDue: tl.status === "ACTIVE" && (currentEntry?.pastDue ?? false),
            utilityBillStatus: latestUtilityBillStatusByUnitId.get(u.id) ?? null,
            paymentMethod: currentEntry?.method ?? null,
            currentDueDate: currentEntry?.dueDate ?? null,
            currentPaidAt: currentEntry?.paidAt ?? null,
            startDate: tl.startDate,
            leftOn: tl.status !== "ACTIVE" ? (tl.movedOutAt ?? tl.endDate) : null,
            formerDueAmount,
          };
        })
      )
    ), (row) => row.unitLabel);
  });

  // Vacant units grouped by property, for the global Add Tenant dialog's
  // cascading Property → Unit picker — a unit counts as vacant when it's
  // ACTIVE and has no currently-active lease.
  const propertiesWithVacantUnits = properties
    .map((p) => ({
      id: p.id,
      name: p.name,
      units: p.unitTypes.flatMap((ut) =>
        ut.units
          .filter((u) => u.status === "ACTIVE" && !u.tenantLeases.some((tl) => tl.status === "ACTIVE"))
          .map((u) => ({
            id: u.id,
            label: u.label,
            unitTypeLabel: ut.label,
            tenantDefaultRentAmount:
              u.tenantDefaultRentAmount != null
                ? Number(u.tenantDefaultRentAmount)
                : ut.tenantDefaultRentAmount != null
                  ? Number(ut.tenantDefaultRentAmount)
                  : null,
            tenantDefaultDownpaymentAmount:
              u.tenantDefaultDownpaymentAmount != null
                ? Number(u.tenantDefaultDownpaymentAmount)
                : ut.tenantDefaultDownpaymentAmount != null
                  ? Number(ut.tenantDefaultDownpaymentAmount)
                  : null,
          }))
      ),
    }))
    .filter((p) => p.units.length > 0);

  const activeTenants = tenants.filter((t) => t.leaseStatus === "ACTIVE");
  const expectedIncome = activeTenants
    .filter((t) => leaseStartedBy(t.startDate, dhakaMonthKey(now)))
    .reduce((sum, t) => sum + t.monthlyRentAmount + t.serviceChargeAmount, 0);
  const totalOverdueRent = activeTenants.reduce((sum, t) => sum + t.overdueAmount, 0);
  const totalPastDueRent = activeTenants.reduce((sum, t) => sum + t.pastDueAmount, 0);
  const collectedThisMonth = Number(collected._sum.amount ?? 0);
  const settledThisMonthCount = activeTenants.filter(
    (t) => t.rentStatus === "PAID" || t.rentStatus === "ADJUSTED_FROM_DOWNPAYMENT"
  ).length;
  const collectionRate =
    activeTenants.length > 0 ? Math.round((settledThisMonthCount / activeTenants.length) * 100) : 0;

  return {
    tenants,
    totalActiveTenants: activeTenants.length,
    expectedIncome,
    collectedThisMonth,
    totalOverdueRent,
    totalPastDueRent,
    collectionRate,
    propertiesWithVacantUnits,
  };
});

export type AllTenantsData = Awaited<ReturnType<typeof getAllTenantsData>>;

// The "ভাড়া আদায়" (Rent Collection) page's own view of the exact same
// underlying data getAllTenantsData() already computes — a focused worklist
// of this month's rent status per active lease, rather than the Tenants
// page's full directory. Former/vacated leases don't owe current rent, so
// they're excluded here (they still appear on the Tenants page).
export async function getRentCollectionData(requestedMonth?: string, tenantLeaseId?: string) {
  const data = await getAllTenantsData();
  const now = dhakaNow();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const selectedMonth = resolveRentCollectionMonth(requestedMonth, currentMonth);
  const activeTenants = data.tenants.filter((t) => t.leaseStatus === "ACTIVE" && (!tenantLeaseId || t.id === tenantLeaseId));
  const leaseFilter = { in: activeTenants.map((tenant) => tenant.id) };
  const [selectedRows, recordedMonths, printed, received, readied, receipts, billCash, paidThroughByLease] = await Promise.all([
    prisma.rentPayment.findMany({
      where: { tenantLeaseId: leaseFilter, month: selectedMonth },
      select: {
        tenantLeaseId: true,
        dueDate: true,
        dueAmount: true,
        paidAmount: true,
        paidAt: true,
        status: true,
        transactions: { orderBy: { date: "desc" }, select: { method: true } },
      },
    }),
    prisma.rentPayment.findMany({
      where: { month: { lte: currentMonth } },
      distinct: ["month"],
      orderBy: { month: "desc" },
      select: { month: true },
    }),
    prisma.rentBillPrint.groupBy({
      by: ["tenantLeaseId"],
      where: { month: selectedMonth, tenantLeaseId: leaseFilter },
      _max: { revision: true, printedAt: true },
    }),
    prisma.transaction.groupBy({
      by: ["tenantLeaseId"],
      where: {
        tenantLeaseId: leaseFilter,
        direction: "INCOMING",
        amount: { gt: 0 },
        OR: [
          { type: "RENT_RECEIVED_FROM_TENANT", rentPayment: { month: selectedMonth } },
          { type: "UTILITY_REIMBURSEMENT_FROM_TENANT", utilityBill: { month: selectedMonth } },
        ],
      },
      _max: { date: true },
    }),
    prisma.rentBillReady.findMany({
      where: { tenantLeaseId: leaseFilter, month: selectedMonth },
      select: { tenantLeaseId: true, preparedAt: true },
    }),
    getRentReceipts(selectedMonth, tenantLeaseId),
    getBillCash(selectedMonth, tenantLeaseId),
    // How far each one has paid, for the grey "take money" button (see rent-paid-through.ts).
    getRentPaidThrough(activeTenants.map((tenant) => tenant.id)),
  ]);
  const readyByLease = new Map(readied.map((item) => [item.tenantLeaseId, item.preparedAt]));
  const trackedMonths = currentMonth >= LEDGER_START_MONTH
    ? paymentMonthRange(LEDGER_START_MONTH, currentMonth, 600)
    : [];
  const rowByLease = new Map(selectedRows.map((row) => [row.tenantLeaseId, row]));
  const printByLease = new Map(printed.map((item) => [item.tenantLeaseId, item._max]));
  const receivedByLease = new Map(received.map((item) => [item.tenantLeaseId, item._max.date]));
  const [year, monthNumber] = selectedMonth.split("-").map(Number);

  const rows = activeTenants.flatMap((tenant) => {
    const row = rowByLease.get(tenant.id);
    const print = printByLease.get(tenant.id);
    // Before the ledger reset, only explicitly recorded months are real dues.
    if (!row && selectedMonth < LEDGER_START_MONTH) return [];
    const leaseStartMonth = `${tenant.startDate.getFullYear()}-${String(tenant.startDate.getMonth() + 1).padStart(2, "0")}`;
    if (!row && leaseStartMonth > selectedMonth) return [];

    const dueAmount = row ? Number(row.dueAmount) : tenant.monthlyRentAmount + tenant.serviceChargeAmount;
    const paidAmount = row ? Number(row.paidAmount) : 0;
    const gap = Math.max(0, dueAmount - paidAmount);
    const dueDate = row?.dueDate ?? new Date(year, monthNumber - 1, RENT_DUE_DAY);
    const pastDue = gap > 0 && isMonthPastDue(selectedMonth, RENT_DUE_DAY, now);

    return [{
      ...tenant,
      rentStatus: row?.status ?? "UNPAID",
      overdueAmount: gap,
      pastDueAmount: pastDue ? gap : 0,
      pastDueMonthsCount: pastDue ? 1 : 0,
      rentPastDue: pastDue,
      paymentMethod: joinMethods((row?.transactions ?? []).map((entry) => entry.method)),
      currentDueDate: dueDate,
      currentPaidAt: row?.paidAt ?? null,
      selectedPaidAmount: paidAmount,
      selectedDueAmount: dueAmount,
      olderDueAmount: Math.round(tenant.overdueMonths.filter((month) => month.month < selectedMonth)
        .reduce((sum, month) => sum + month.gap * 100, 0)) / 100,
      printRevision: print?.revision ?? 0,
      // Prepared and still waiting to be printed.
      readyAt: isBillReady(readyByLease.get(tenant.id), print?.printedAt) ? readyByLease.get(tenant.id)! : null,
      lastPrintedAt: print?.printedAt ?? null,
      lastReceivedAt: receivedByLease.get(tenant.id) ?? null,
      // Money that arrived in the selected month, for any month's rent.
      received: receipts.filter((receipt) => receipt.leaseId === tenant.id),
    }];
  });
  const payments = rows.map((row) => ({ ...row, paidThrough: paidThroughByLease[row.id] ?? null }));
  const totalDue = payments.reduce((sum, payment) => sum + payment.selectedDueAmount, 0);
  const totalCollected = payments.reduce((sum, payment) => sum + payment.selectedPaidAmount, 0);
  const totalRemaining = payments.reduce((sum, payment) => sum + payment.overdueAmount, 0);
  return {
    payments,
    totalDue,
    totalCollected,
    totalRemaining,
    collectionRate: collectionRatePercent(totalCollected, totalDue),
    cash: splitRentCash(receipts, selectedMonth),
    billCash,
    // Money from tenants who have no row here because they have since left.
    departedReceipts: receipts.filter((receipt) => !activeTenants.some((tenant) => tenant.id === receipt.leaseId)),
    selectedMonth,
    availableMonths: Array.from(new Set([currentMonth, ...trackedMonths, ...recordedMonths.map((row) => row.month)])).sort().reverse(),
  };
}

export type RentCollectionData = Awaited<ReturnType<typeof getRentCollectionData>>;

// Every shop one person has rented, in any market, with the rent still owed on each: the same ledger
// as that shop's own page. Without a move-out day only the written months count, as on the arrears page.
export async function getPersonLeases(tenantId: string) {
  const currentMonth = dhakaMonthKey(dhakaNow());
  const leases = await prisma.tenantLease.findMany({
    where: { tenantId, unit: { unitType: { property: { deletedAt: null } } } },
    orderBy: [{ status: "asc" }, { startDate: "desc" }],
    select: {
      id: true, status: true, startDate: true, movedOutAt: true, endDate: true,
      monthlyRentAmount: true, serviceChargeType: true, serviceChargeValue: true,
      unit: { select: { label: true, unitType: { select: { property: { select: { id: true, name: true } } } } } },
      rentRates: { orderBy: { effectiveMonth: "asc" } },
      rentPayments: { select: { id: true, month: true, dueDate: true, dueAmount: true, paidAmount: true, status: true, paidAt: true } },
    },
  });
  return leases.map((lease) => {
    const terms = leaseFallbackTerms(lease);
    const rates = numericRentRates(lease.rentRates);
    const left = lease.status !== "ACTIVE";
    const endedAt = lease.movedOutAt ?? lease.endDate;
    const ledger = buildRentLedger(
      lease.startDate,
      (month) => rentTermsDueAmount(resolveRentTermsForMonth(terms, rates, month)),
      lease.rentPayments.map((payment) => ({ ...payment, dueAmount: Number(payment.dueAmount), paidAmount: Number(payment.paidAmount) })),
      left ? (endedAt ?? dhakaNow()) : dhakaNow(),
      RENT_DUE_DAY
    );
    return {
      id: lease.id,
      propertyId: lease.unit.unitType.property.id,
      propertyName: lease.unit.unitType.property.name,
      unitLabel: lease.unit.label,
      left,
      endedAt,
      rent: resolveRentTermsForMonth(terms, rates, currentMonth).monthlyRentAmount,
      due: totalOverdue(left && !endedAt ? ledger.filter((entry) => entry.rentPaymentId) : ledger),
    };
  });
}

// Full profile for a single tenancy (one TenantLease, not "this person across
// every property they've ever rented" — a tenant who moves to a different
// unit later gets a fresh profile page for that new lease, same as how a
// vacated lease's page stays a frozen historical record).
export async function getTenantProfile(leaseId: string) {
  const [lease, tenantIdOrder] = await Promise.all([
    prisma.tenantLease.findUnique({
      where: { id: leaseId },
      include: {
        tenant: {
          include: { documents: { orderBy: { uploadedAt: "desc" } } },
        },
        unit: {
          select: {
            label: true,
            unitType: {
              select: {
                label: true,
                property: { select: { id: true, name: true } },
              },
            },
          },
        },
        rentPayments: {
          orderBy: { dueDate: "desc" },
          include: {
            transactions: {
              orderBy: { date: "desc" },
              select: { id: true, amount: true, method: true, date: true },
            },
            _count: { select: { transactions: true, downpaymentAdjustments: true } },
          },
        },
        rentRates: { orderBy: { effectiveMonth: "asc" } },
        utilityBillDefaults: true,
        documents: { orderBy: { uploadedAt: "desc" } },
        downpaymentAdjustments: {
          orderBy: { createdAt: "desc" },
          include: { rentPayment: { select: { month: true } } },
        },
      },
    }),
    // Stable "T-1001"-style display id, ordered by Tenant.createdAt — same
    // convention as Property's "P-001" ids in properties-data.ts.
    prisma.tenant.findMany({ orderBy: { createdAt: "asc" }, select: { id: true } }),
  ]);
  if (!lease) return null;

  const displayId = `T-${1000 + tenantIdOrder.findIndex((t) => t.id === lease.tenantId) + 1}`;

  // Utility bills scoped to this tenant's own unit only — a property-wide
  // bill (unitId null) isn't this tenant's individually, so it's excluded
  // here even though it'd show on the property's own utility bills section.
  const unitUtilityBills = await prisma.utilityBill.findMany({
    where: { unitId: lease.unitId },
    orderBy: { dueDate: "desc" },
    select: {
      id: true,
      tenantLeaseId: true,
      type: true,
      month: true,
      dueDate: true,
      createdAt: true,
      amount: true,
      paidAmount: true,
      status: true,
      paidByCompany: true,
      meterReading: true,
      previousMeterReadingOverride: true,
      meterLabel: true,
      transactions: { orderBy: { date: "desc" }, select: { type: true, amount: true, method: true, date: true } },
    },
  });
  const meterNameByBillId = await meterNames(unitUtilityBills.map((b) => ({ id: b.id, type: b.type, unitId: lease.unitId, meterLabel: b.meterLabel })));
  const unitConsumptionByBillId = attachElectricityConsumption(
    unitUtilityBills.map((b) => ({
      id: b.id,
      type: b.type,
      unitId: lease.unitId,
      dueDate: b.dueDate,
      createdAt: b.createdAt,
      meterReading: b.meterReading != null ? Number(b.meterReading) : null,
      previousMeterReadingOverride: b.previousMeterReadingOverride == null ? null : Number(b.previousMeterReadingOverride),
      meterLabel: b.meterLabel,
    }))
  );
  // Ended leases stop owing rent the day they left — same reasoning as
  // getAllTenantsData: build the ledger only through when they were actually
  // still renting, not all the way to today.
  const ledgerAsOf =
    lease.status === "ACTIVE" ? dhakaNow() : (lease.movedOutAt ?? lease.endDate ?? dhakaNow());
  const fallbackTerms = {
    monthlyRentAmount: Number(lease.monthlyRentAmount),
    serviceChargeType: lease.serviceChargeType,
    serviceChargeValue: lease.serviceChargeValue != null ? Number(lease.serviceChargeValue) : null,
  };
  const rentRates = numericRentRates(lease.rentRates);
  const currentTerms = resolveRentTermsForMonth(fallbackTerms, rentRates, dhakaMonthKey(dhakaNow()));
  const leaseServiceChargeAmount = computeServiceChargeAmount(
    currentTerms.monthlyRentAmount,
    currentTerms.serviceChargeType,
    currentTerms.serviceChargeValue
  );
  // "Rent due" is rent + service charge bundled as one figure — see the
  // matching note in getAllTenantsData above.
  const ledger = buildRentLedger(
    lease.startDate,
    (month) => rentTermsDueAmount(resolveRentTermsForMonth(fallbackTerms, rentRates, month)),
    lease.rentPayments.map((rp) => ({
      id: rp.id,
      month: rp.month,
      dueDate: rp.dueDate,
      dueAmount: Number(rp.dueAmount),
      paidAmount: Number(rp.paidAmount),
      status: rp.status,
      paidAt: rp.paidAt,
      method: joinMethods(rp.transactions.map((entry) => entry.method)),
    })),
    ledgerAsOf,
    RENT_DUE_DAY
  );
  // Every amount received for a month (not just the latest), so a balance paid later is visible.
  const rentReceipts = await prisma.transaction.findMany({
    where: { tenantLeaseId: lease.id, type: "RENT_RECEIVED_FROM_TENANT", rentPaymentId: { not: null } },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    select: { id: true, rentPaymentId: true, amount: true, date: true },
  });
  const installmentsByPaymentId = new Map<string, { id: string; amount: number; date: Date }[]>();
  for (const receipt of rentReceipts) {
    const list = installmentsByPaymentId.get(receipt.rentPaymentId!) ?? [];
    list.push({ id: receipt.id, amount: Number(receipt.amount), date: receipt.date });
    installmentsByPaymentId.set(receipt.rentPaymentId!, list);
  }
  // Listed one by one when the month cannot be edited or deleted as a whole: paid in several goes,
  // or partly out of the advance.
  const installmentsOf = (rentPaymentId: string) =>
    paymentEditDetailsById.get(rentPaymentId)?.editable ? [] : installmentsByPaymentId.get(rentPaymentId) ?? [];
  const paymentCreatedAtById = new Map(lease.rentPayments.map((payment) => [payment.id, payment.createdAt]));
  const paymentEditDetailsById = new Map(
    lease.rentPayments.map((payment) => [
      payment.id,
      {
        editable: payment._count.transactions === 1 && payment._count.downpaymentAdjustments === 0,
        fromAdvance: payment._count.downpaymentAdjustments > 0,
        transaction: payment.transactions[0] ?? null,
      },
    ])
  );
  // Newest first, matching the payment-history table's existing convention —
  // the ledger itself builds chronologically ascending.
  const payments = [...ledger].reverse().map((e) => {
    const editDetails = e.rentPaymentId ? paymentEditDetailsById.get(e.rentPaymentId) : null;
    return {
      id: e.rentPaymentId ?? `virtual-${e.month}`,
      month: e.month,
      dueDate: e.dueDate,
      dueAmount: e.dueAmount,
      paidAmount: e.paidAmount,
      status: e.status,
      paidAt: e.paidAt,
      createdAt: e.rentPaymentId ? (paymentCreatedAtById.get(e.rentPaymentId) ?? null) : null,
      installments: e.rentPaymentId ? installmentsOf(e.rentPaymentId) : [],
      method: e.method ?? null,
      fromAdvance: editDetails?.fromAdvance ?? false,
      pastDue: e.pastDue,
      editable: editDetails?.editable ?? false,
      transactionAmount: editDetails?.transaction ? Number(editDetails.transaction.amount) : null,
      transactionDate: editDetails?.transaction?.date ?? null,
      transactionMethod: editDetails?.transaction?.method ?? null,
      // No RentPayment row exists yet for this month — nobody has recorded
      // anything, it's shown purely so the arrears aren't invisible.
      isVirtual: e.rentPaymentId === null,
    };
  });
  const overdueMonths = overdueEntries(ledger);
  // Rent already received for months the ledger hasn't reached yet (advance), oldest first.
  const ledgerEndMonth = ledger.at(-1)?.month ?? dhakaMonthKey(dhakaNow());
  const advanceMonths = lease.rentPayments
    .filter((payment) => payment.month > ledgerEndMonth && Number(payment.paidAmount) > 0)
    .map((payment) => ({
      id: payment.id,
      month: payment.month,
      dueAmount: Number(payment.dueAmount),
      paidAmount: Number(payment.paidAmount),
      // Same rule as the history table: one entry and no deposit adjustment can be deleted.
      editable: paymentEditDetailsById.get(payment.id)?.editable ?? false,
      installments: installmentsOf(payment.id),
    }))
    .sort((a, b) => a.month.localeCompare(b.month));
  const advancePaid = advanceMonths.reduce((sum, row) => sum + row.paidAmount, 0);

  const totalDue = ledger.reduce((sum, e) => sum + e.dueAmount, 0);
  const totalPaid = ledger.reduce((sum, e) => sum + e.paidAmount, 0);
  const remaining = totalOverdue(ledger);

  // "Tracked" stats (on-time rate, average payment day, preferred method)
  // are scoped to the most recent 6 months only — a tenant's payment habits
  // years ago matter less than their recent pattern, and this also mirrors
  // the payment-history table's own display window.
  const tracked = payments.slice(0, 6);
  const settled = tracked.filter((p) => p.paidAt != null);
  const { judged: judgedMonths, rate: onTimeRate } = onTimeSummary(
    // Someone who came after the due day could not have paid their first month any sooner.
    tracked.map((p) => ({ ...p, dueDate: p.dueDate < lease.startDate ? lease.startDate : p.dueDate })),
    dhakaISO,
  );
  const avgPaymentDay =
    settled.length > 0
      ? Math.round(settled.reduce((sum, p) => sum + p.paidAt!.getDate(), 0) / settled.length)
      : null;

  const methodCounts = new Map<string, number>();
  settled.forEach((p) => {
    for (const method of p.method?.split("+") ?? []) methodCounts.set(method, (methodCounts.get(method) ?? 0) + 1);
  });
  let preferredMethod: string | null = null;
  let preferredMethodCount = 0;
  methodCounts.forEach((count, method) => {
    if (count > preferredMethodCount) {
      preferredMethodCount = count;
      preferredMethod = method;
    }
  });

  const now = dhakaNow();
  const durationMonths = Math.max(
    0,
    (now.getFullYear() - lease.startDate.getFullYear()) * 12 + (now.getMonth() - lease.startDate.getMonth())
  );

  return {
    id: lease.id,
    tenantId: lease.tenantId,
    displayId,
    tenantName: lease.tenant.name,
    occupation: lease.tenant.occupation,
    contactInfo: lease.tenant.contactInfo,
    tenantType: lease.tenant.type,
    nidNumber: lease.tenant.nidNumber,
    businessRegistrationNumber: lease.tenant.businessRegistrationNumber,
    leaseStatus: lease.status,
    utilityBillDefaults: serializeUtilityBillDefaults(lease.utilityBillDefaults),
    propertyId: lease.unit.unitType.property.id,
    propertyName: lease.unit.unitType.property.name,
    unitId: lease.unitId,
    unitTypeLabel: lease.unit.unitType.label,
    unitLabel: lease.unit.label,
    startDate: lease.startDate,
    endDate: lease.endDate,
    movedOutAt: lease.movedOutAt,
    durationMonths,
    monthlyRentAmount: currentTerms.monthlyRentAmount,
    configuredMonthlyRentAmount: Number(lease.monthlyRentAmount),
    latestRentEffectiveMonth: lease.rentRates.at(-1)?.effectiveMonth ?? null,
    initialDownpaymentAmount: Number(lease.initialDownpaymentAmount),
    currentDownpaymentBalance: Number(lease.currentDownpaymentBalance),
    serviceChargeType: currentTerms.serviceChargeType,
    serviceChargeValue: currentTerms.serviceChargeValue,
    configuredServiceChargeType: lease.serviceChargeType,
    configuredServiceChargeValue:
      lease.serviceChargeValue != null ? Number(lease.serviceChargeValue) : null,
    serviceChargeAmount: leaseServiceChargeAmount,
    notes: lease.notes,
    payments,
    overdueMonths,
    advanceMonths,
    advancePaid,
    paymentProgress: ledger.map((entry) => ({
      month: entry.month,
      dueAmount: entry.dueAmount,
      paidAmount: entry.paidAmount,
    })),
    rentRates,
    rentPastDue: lease.status === "ACTIVE" && (ledger[ledger.length - 1]?.pastDue ?? false),
    trackedMonths: judgedMonths,
    totalDue,
    totalPaid,
    remaining,
    onTimeRate,
    avgPaymentDay,
    preferredMethod,
    rentStatus: lease.status === "ACTIVE" ? (ledger[ledger.length - 1]?.status ?? null) : null,
    // Tenant-level docs (NID/photo) and lease-level docs (agreement copy)
    // kept as separate arrays so the profile page can label them distinctly.
    tenantDocuments: lease.tenant.documents.map((d) => ({
      id: d.id,
      fileUrl: d.fileUrl,
      fileType: d.fileType,
      label: d.label,
      uploadedAt: d.uploadedAt,
    })),
    leaseDocuments: lease.documents.map((d) => ({
      id: d.id,
      fileUrl: d.fileUrl,
      fileType: d.fileType,
      label: d.label,
      uploadedAt: d.uploadedAt,
    })),
    utilityBills: unitUtilityBills.filter((b) => b.tenantLeaseId == null || b.tenantLeaseId === lease.id).map((b) => {
      const split = splitUtilityBillTransactions(
        b.transactions.map((t) => ({ type: t.type, amount: Number(t.amount), method: t.method }))
      );
      return {
        id: b.id,
        type: b.type,
        dueDate: b.dueDate,
        amount: Number(b.amount),
        paidAmount: Number(b.paidAmount),
        status: b.status,
        paidByCompany: b.paidByCompany,
        paymentMethod: split.method,
        // Latest settlement date (transactions come back newest first).
        paidAt: b.transactions[0]?.date ?? null,
        collectedFromTenant: split.collectedFromTenant,
        companyAbsorbedAmount: split.companyAbsorbedAmount,
        profitAmount: split.profitAmount,
        unitLabel: lease.unit.label,
        unitId: lease.unitId,
        month: b.month,
        tenantLeaseId: lease.status === "ACTIVE" ? lease.id : null,
        propertyId: lease.unit.unitType.property.id,
        meterReading: b.meterReading != null ? Number(b.meterReading) : null,
        meterLabel: b.meterLabel,
        meterName: meterNameByBillId.get(b.id) ?? null,
        previousMeterReadingOverride: b.previousMeterReadingOverride == null ? null : Number(b.previousMeterReadingOverride),
        previousMeterReading: unitConsumptionByBillId.get(b.id)?.previousReading ?? null,
        consumptionUnits: unitConsumptionByBillId.get(b.id)?.consumption ?? null,
      };
    }),
    // Every time rent was settled by drawing down the deposit instead of a
    // real cash payment (round 16's "adjust from downpayment" mode) — this
    // is the ledger that explains initialDownpaymentAmount → currentDownpaymentBalance.
    downpaymentAdjustments: lease.downpaymentAdjustments.map((a) => ({
      id: a.id,
      amountAdjusted: Number(a.amountAdjusted),
      reason: a.reason,
      createdAt: a.createdAt,
      month: a.rentPayment.month,
    })),
    totalAdjustedFromDownpayment: lease.downpaymentAdjustments.reduce(
      (sum, a) => sum + Number(a.amountAdjusted),
      0
    ),
  };
}

export type TenantProfile = NonNullable<Awaited<ReturnType<typeof getTenantProfile>>>;
