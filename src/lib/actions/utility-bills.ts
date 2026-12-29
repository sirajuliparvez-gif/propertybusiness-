"use server";

import { dhakaISO, dhakaToday, dhakaTodayISO } from "@/lib/dhaka-time";
import { isPaymentMonth } from "@/lib/payment-month";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import type { Prisma } from "@/generated/prisma/client";
import { hasMonthlyTenantUtilityBill, hasMonthlyTenantUtilityBillAmong, prepareTenantUtilityBillRows, readMeterLabel, readUtilityBillFields, validateTenantUtilityBills, validMeterReadings } from "@/lib/utility-bill-entry";
import { prisma } from "@/lib/prisma";
import { MAX_MONEY_AMOUNT } from "@/lib/money-input";
import { redirect } from "@/i18n/navigation";
import { applyUtilityBillInstallment } from "@/lib/payment-progress";
import { saveOnce } from "@/lib/save-once";
import { readPaymentParts, splitByPart } from "@/lib/take-money";
import { requireCurrentUser, requireAdmin } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit";
import { isValidTransactionDate } from "@/lib/transaction-edit";
import { readUtilityType, serializeUtilityBillDefaults, utilityBillTypes } from "@/lib/utility-bill-defaults";

function str(formData: FormData, key: string) {
  const v = formData.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

export async function getTenantUtilityBillDefaults(tenantLeaseId: string) {
  await requireCurrentUser();
  return serializeUtilityBillDefaults(await prisma.tenantUtilityBillDefault.findMany({ where: { tenantLeaseId } }));
}

export async function saveTenantUtilityBillDefaults(tenantLeaseId: string, formData: FormData) {
  await requireCurrentUser();
  const defaults: Prisma.TenantUtilityBillDefaultCreateManyInput[] = [];
  for (const type of utilityBillTypes) {
    const amount = str(formData, `amount-${type}`);
    if (amount != null && (!/^(\d{1,12}(\.\d{1,2})?|\.\d{1,2})$/.test(amount) || Number(amount) <= 0)) return false;
    const payer = formData.get(`payer-${type}`);
    const paidByCompany = type === "WATER" || payer === "company" ? true : payer === "tenant" ? false : null;
    if (amount != null || (paidByCompany != null && type !== "WATER")) {
      defaults.push({ tenantLeaseId, type, amount, paidByCompany });
    }
  }

  const saved = await prisma.$transaction(async (tx) => {
    const [lease] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "TenantLease" WHERE id = ${tenantLeaseId} AND status = 'ACTIVE' FOR UPDATE
    `;
    if (!lease) return false;
    await tx.tenantUtilityBillDefault.deleteMany({ where: { tenantLeaseId } });
    await tx.tenantUtilityBillDefault.createMany({ data: defaults });
    return true;
  });

  if (saved) {
    revalidatePath("/[locale]/tenants/[id]", "page");
    revalidatePath("/[locale]/utility-bills", "page");
    revalidatePath("/[locale]/properties/[id]", "page");
  }
  return saved;
}

// Every reason an edit/delete can be refused, as a stable key the client
// translates — the dialogs stay open and show the message instead of the
// action throwing (which would blow up the whole page). Success is the
// other branch: the action redirects back to `returnTo` and never returns.
export type UtilityBillErrorCode =
  | "missingFields"
  | "notFound"
  | "unitNotInProperty"
  | "amountBelowPaid"
  | "hasPayments"
  | "invalidMeterReading"
  | "billChanged"
  | "utilityBillDuplicateMonth";

export type UtilityBillActionResult = { ok: true } | { ok: false; error: UtilityBillErrorCode };

function isUtilityBillWriteConflict(error: unknown) {
  return error instanceof Error && "code" in error && error.code === "P2034";
}

export async function addUtilityBill(formData: FormData) {
  await requireCurrentUser();
  const locale = await getLocale();
  const propertyId = str(formData, "propertyId");
  const fields = readUtilityBillFields(formData);
  if (!propertyId || !fields || !isValidTransactionDate(fields.dueDate)) throw new Error("Missing required bill fields");
  if (!validMeterReadings(fields.meterReading, fields.previousMeterReadingOverride)) {
    throw new Error("Invalid electricity meter readings");
  }

  const unitId = str(formData, "unitId");
  const billAmount = Number(fields.amount);
  if (!Number.isFinite(billAmount) || billAmount <= 0 || billAmount > MAX_MONEY_AMOUNT) {
    return { ok: false, error: "utilityBillInvalidAmount" } as const;
  }
  if (unitId && !await prisma.unit.findFirst({ where: { id: unitId, unitType: { propertyId } }, select: { id: true } })) {
    return { ok: false, error: "billErrUnitNotInProperty" } as const;
  }
  const dueDate = new Date(fields.dueDate);
  const month = fields.dueDate.slice(0, 7);
  try {
    const saved = await prisma.$transaction(async (tx) => {
      const lease = unitId ? await tx.tenantLease.findFirst({
        where: { unitId, startDate: { lte: new Date(`${fields.dueDate}T23:59:59.999+06:00`) }, status: "ACTIVE", unit: { unitType: { propertyId } } },
        orderBy: [{ startDate: "desc" }, { id: "asc" }],
        select: { id: true, unitId: true, startDate: true, utilityBillDefaults: true },
      }) : null;
      if (lease && await hasMonthlyTenantUtilityBill(tx, lease, month, [fields.type], undefined, fields.meterLabel)) return false;
      const locked = lease?.utilityBillDefaults.find((item) => item.type === fields.type);
      await tx.utilityBill.create({
        data: {
          ...fields, propertyId, unitId, dueDate, month,
          amount: (fields.meterLabel ? null : locked?.amount) ?? fields.amount,
          paidByCompany: locked?.paidByCompany ?? fields.paidByCompany,
        },
      });
      return true;
    }, { isolationLevel: "Serializable" });
    if (!saved) return { ok: false, error: "utilityBillDuplicateMonth" } as const;
  } catch (error) {
    if (isUtilityBillWriteConflict(error)) return { ok: false, error: "billChanged" } as const;
    throw error;
  }

  // Reachable from both the per-property page and the cross-property global
  // Utility Bills page — each redirects back to wherever it was submitted from.
  const returnTo = str(formData, "returnTo") ?? `/properties/${propertyId}`;
  revalidatePath(returnTo);
  redirect({ href: returnTo, locale });
}

export type OlderUtilityDueResult =
  | { ok: true; id: string }
  | { ok: false; error: "invalid" | "notFound" | "beforeLeaseStart" | "exists" };

// Records an unpaid utility bill of an earlier month for the tenant (e.g. one that was never entered), so it
// can be added to the bill and collected like any other due. Water is the company's own cost and never billed.
export async function addOlderUtilityDue(tenantLeaseId: string, type: string, month: string, amount: number): Promise<OlderUtilityDueResult> {
  await requireCurrentUser();
  const billable = ["ELECTRICITY", "GAS", "WASTE", "SECURITY", "OTHER"] as const;
  const billType = billable.find((entry) => entry === type);
  if (!billType || !isPaymentMonth(month) || month >= dhakaTodayISO().slice(0, 7) || !Number.isFinite(amount) || amount <= 0 ||
      amount > 100_000_000 || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) return { ok: false, error: "invalid" };
  const lease = await prisma.tenantLease.findUnique({
    where: { id: tenantLeaseId },
    select: { id: true, status: true, startDate: true, unitId: true, unit: { select: { unitType: { select: { propertyId: true } } } } },
  });
  if (!lease || lease.status !== "ACTIVE") return { ok: false, error: "notFound" };
  const startDay = dhakaISO(lease.startDate);
  if (month < startDay.slice(0, 7)) return { ok: false, error: "beforeLeaseStart" };
  const dueDay = `${month}-10` < startDay ? startDay : `${month}-10`;
  const propertyId = lease.unit.unitType.propertyId;
  const id = await prisma.$transaction(async (tx) => {
    if (await hasMonthlyTenantUtilityBill(tx, lease, month, [billType], undefined, null)) return null;
    const bill = await tx.utilityBill.create({
      data: {
        propertyId, unitId: lease.unitId, tenantLeaseId: lease.id, type: billType, month,
        dueDate: new Date(dueDay), amount, paidByCompany: false, status: "UNPAID",
      },
      select: { id: true },
    });
    return bill.id;
  }, { isolationLevel: "Serializable" });
  if (!id) return { ok: false, error: "exists" };
  const locale = await getLocale();
  for (const path of ["/utility-bills", "/utility-bills/arrears", "/rent", `/tenants/${tenantLeaseId}`, `/rent/${tenantLeaseId}/invoice`, `/tenants/${tenantLeaseId}/invoice`, `/properties/${propertyId}`]) {
    revalidatePath(`/${locale}${path}`);
  }
  return { ok: true, id };
}

export async function getPreviousTenantMeterReading(tenantLeaseId: string, dueDate: string, meterLabel?: string) {
  await requireCurrentUser();
  if (!isValidTransactionDate(dueDate)) return null;
  return findPreviousMeterReading(dueDate, { unit: { tenantLeases: { some: { id: tenantLeaseId } } }, meterLabel: readMeterLabel("ELECTRICITY", meterLabel) });
}

export async function getPreviousPropertyMeterReading(propertyId: string, unitId: string, dueDate: string, meterLabel?: string) {
  await requireCurrentUser();
  if (!propertyId || !isValidTransactionDate(dueDate)) return null;
  return findPreviousMeterReading(dueDate, { propertyId, unitId: unitId || null, property: { deletedAt: null }, meterLabel: readMeterLabel("ELECTRICITY", meterLabel) });
}

async function findPreviousMeterReading(dueDate: string, scope: Prisma.UtilityBillWhereInput) {
  const previousBill = await prisma.utilityBill.findFirst({
    where: {
      type: "ELECTRICITY",
      meterReading: { not: null },
      dueDate: { lte: new Date(dueDate) },
      ...scope,
    },
    orderBy: [{ dueDate: "desc" }, { createdAt: "desc" }],
    select: { dueDate: true, meterReading: true },
  });
  return previousBill?.meterReading == null ? null : {
    date: dhakaISO(previousBill.dueDate),
    reading: Number(previousBill.meterReading),
  };
}

export async function addTenantUtilityBills(
  tenantLeaseId: string,
  billingMonth: string,
  bills: FormData[],
) {
  await requireCurrentUser();
  const validated = validateTenantUtilityBills(billingMonth, bills);
  if (!validated.ok) return validated;

  let propertyId: string;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const lease = await tx.tenantLease.findUnique({
        where: { id: tenantLeaseId },
        select: { id: true, status: true, startDate: true, unitId: true, utilityBillDefaults: true, unit: { select: { unitType: { select: { propertyId: true } } } } },
      });
      if (!lease) return { ok: false, error: "utilityBillOutsideLease" } as const;
      const propertyId = lease.unit.unitType.propertyId;
      const rows = prepareTenantUtilityBillRows(lease, propertyId, billingMonth, validated.bills);
      if (!rows) return { ok: false, error: "utilityBillOutsideLease" } as const;
      if (await hasMonthlyTenantUtilityBillAmong(tx, lease, billingMonth, rows)) {
        return { ok: false, error: "utilityBillDuplicateMonth" } as const;
      }
      await tx.utilityBill.createMany({ data: rows });
      return { ok: true, propertyId } as const;
    }, { isolationLevel: "Serializable" });
    if (!result.ok) return result;
    propertyId = result.propertyId;
  } catch (error) {
    if (isUtilityBillWriteConflict(error)) return { ok: false, error: "invoiceBillChanged" } as const;
    throw error;
  }

  const locale = await getLocale();
  revalidatePath(`/${locale}/tenants/${tenantLeaseId}`);
  revalidatePath(`/${locale}/tenants/${tenantLeaseId}/invoice`);
  revalidatePath(`/${locale}/rent/${tenantLeaseId}/invoice`);
  revalidatePath(`/${locale}/utility-bills`);
  revalidatePath(`/${locale}/properties/${propertyId}`);
  return { ok: true } as const;
}

export type MeterReadingInput = {
  leaseId: string;
  meterLabel: string | null;
  reading: string;
  previous: string;
  amount: string;
  // Worked out from the unit price; otherwise the amount was typed or is fixed for the tenant.
  atRate: boolean;
};

// Many shops' electricity bills from one page of readings. Each shop goes through the same checks
// as a bill added on its own, and one shop that is refused does not stop the rest.
export async function addMeterReadings({ month, billDate, rate, rows }: {
  month: string;
  billDate: string;
  rate: string;
  rows: MeterReadingInput[];
}) {
  await requireCurrentUser();
  if (!isPaymentMonth(month) || !isValidTransactionDate(billDate) || !rows.length || rows.length > 1000) throw new Error("Invalid meter readings");
  const leaseIds = [...new Set(rows.map((row) => row.leaseId))];
  const leases = await prisma.tenantLease.findMany({ where: { id: { in: leaseIds } }, select: { id: true, startDate: true } });
  const startDay = new Map(leases.map((lease) => [lease.id, dhakaISO(lease.startDate)]));
  const failed: { leaseId: string; error: string }[] = [];
  let saved = 0;
  for (const leaseId of leaseIds) {
    // A tenant who came later in the month gets the bill from their first day.
    const start = startDay.get(leaseId) ?? billDate;
    const bills = rows.filter((row) => row.leaseId === leaseId).map((row) => {
      const bill = new FormData();
      bill.set("type", "ELECTRICITY");
      bill.set("dueDate", billDate < start ? start : billDate);
      // Typed by hand it can carry more than two decimals; money is kept in whole paisa.
      bill.set("amount", String(Math.round(Number(row.amount) * 100) / 100));
      bill.set("meterReading", row.reading);
      bill.set("previousMeterReadingOverride", row.previous);
      if (row.meterLabel) bill.set("meterLabel", row.meterLabel);
      if (row.atRate) bill.set("electricityUnitRate", rate);
      return bill;
    });
    const result = await addTenantUtilityBills(leaseId, month, bills);
    if (result.ok) saved += bills.length;
    else failed.push({ leaseId, error: result.error });
  }
  return { saved, failed };
}

// Settles a bill, possibly only partially, possibly split between the
// tenant's own reimbursement and the company writing off the rest as its own
// cost — e.g. a ৳1000 bill where the tenant pays ৳990 and the company
// absorbs the ৳10 shortfall as a penalty/loss, rather than the old all-one-
// or-all-the-other choice. `tenantAmount` is how much is being collected
// from the tenant THIS call (can be 0, can be partial — more can be
// collected later while the bill sits PARTIAL); `companyCoversRest` closes
// out whatever's left after that as a real UTILITY_EXPENSE right now. Both
// default from the bill's own paidByCompany flag when omitted, so the old
// one-click "pay the whole thing" flow still works unchanged.
export async function payUtilityBill(formData: FormData) {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const billId = formData.get("billId") as string;
  const propertyId = formData.get("propertyId") as string;
  if (!billId || !propertyId) throw new Error("Missing bill or property id");

  const tenantAmountStr = str(formData, "tenantAmount");
  const companyCoversRest = formData.get("companyCoversRest") === "true";
  const typedAmount = tenantAmountStr == null ? 0 : Number(tenantAmountStr);
  if (!Number.isFinite(typedAmount) || typedAmount > MAX_MONEY_AMOUNT) throw new Error("Invalid payment amount");
  // How the tenant's money came: one way, or part cash and part bank, adding up to the amount.
  const parts = typedAmount > 0 ? readPaymentParts(str(formData, "payments"), Math.round(typedAmount * 100)) : [];
  if (!parts) throw new Error("Invalid payment methods");

  // A payment the tenant makes toward this bill also gets a money receipt.
  const { paymentReceiptId } = await saveOnce(str(formData, "requestId"), user.id, async (tx, written) => {
    const bill = await tx.utilityBill.findUnique({
      where: { id: billId },
      select: {
        type: true,
        amount: true,
        paidAmount: true,
        unitId: true,
        tenantLeaseId: true,
        status: true,
        paidByCompany: true,
        propertyId: true,
        unit: {
          select: {
            tenantLeases: { where: { status: "ACTIVE" }, select: { id: true }, take: 1 },
          },
        },
      },
    });
    // Bill already fully paid or gone (stale reference) — silent no-op, the
    // redirect below still refreshes the page to the current true state.
    if (!bill || bill.status === "PAID" || bill.propertyId !== propertyId) return;

    const totalAmount = Number(bill.amount);
    const alreadyPaid = Number(bill.paidAmount);
    const remaining = Math.max(0, totalAmount - alreadyPaid);

    // Water is company policy: never collected from the tenant, no matter
    // what the form sent — enforced server-side too, not just by disabling
    // the input client-side, in case of a stale/tampered form.
    const tenantAmountRaw =
      bill.type === "WATER"
        ? 0
        : tenantAmountStr != null
          ? Number(tenantAmountStr)
          : bill.paidByCompany
            ? 0
            : remaining;
    const { billPortion, profitAmount, companyAmount, newPaidAmount, status: newStatus } =
      applyUtilityBillInstallment({
        totalAmount,
        alreadyPaid,
        tenantPaymentAmount: tenantAmountRaw,
        companyCoversRest,
      });
    if (billPortion <= 0 && companyAmount <= 0 && profitAmount <= 0) return;
    const paidDate = dhakaToday();
    // The bill's part first, anything over it after, each split by the way the money came.
    const billCharge = { amountCents: Math.round(billPortion * 100) };
    const profitCharge = { amountCents: Math.round((billPortion + profitAmount) * 100) - billCharge.amountCents };
    const pieces = splitByPart([billCharge, profitCharge], parts);
    // Money that came one way keeps its exact amount.
    const entries = (charge: typeof billCharge, amount: number) => parts.length === 1
      ? [{ amount, method: parts[0].method, notes: parts[0].reference }]
      : pieces.get(charge)!.map((piece) => ({ amount: piece.amountCents / 100, method: piece.method, notes: piece.reference }));

    const updated = await tx.utilityBill.updateMany({
      where: { id: billId, paidAmount: bill.paidAmount, status: bill.status },
      data: { paidAmount: newPaidAmount, status: newStatus },
    });
    if (updated.count === 0) return;

    if (billPortion > 0) {
      // The company's policy: every other bill gets assigned to whichever
      // tenant's unit it belongs to, the tenant pays the company, and the
      // company pays the utility company separately (outside this system,
      // per the user). So this records the tenant's reimbursement — not the
      // company's own outgoing expense — and is excluded from netProfit the
      // same way DOWNPAYMENT_REFUND_TO_TENANT already is (pass-through, not
      // real income). Older bills without an explicit lease use the unit’s active lease.
      for (const entry of entries(billCharge, billPortion)) await tx.transaction.create({
        data: {
          ...entry,
          ...written,
          propertyId,
          type: "UTILITY_REIMBURSEMENT_FROM_TENANT",
          direction: "INCOMING",
          unitId: bill.unitId,
          tenantLeaseId: bill.tenantLeaseId ?? bill.unit?.tenantLeases[0]?.id ?? null,
          utilityBillId: billId,
          date: paidDate,
        },
      });
    }
    if (profitAmount > 0) {
      // Tenant paid more than the actual bill — a real gain for the company,
      // unlike the reimbursement above, so it counts toward netProfit.
      for (const entry of entries(profitCharge, profitAmount)) await tx.transaction.create({
        data: {
          ...entry,
          ...written,
          propertyId,
          type: "UTILITY_PROFIT_FROM_TENANT",
          direction: "INCOMING",
          unitId: bill.unitId,
          tenantLeaseId: bill.tenantLeaseId ?? bill.unit?.tenantLeases[0]?.id ?? null,
          utilityBillId: billId,
          date: paidDate,
        },
      });
    }
    if (companyAmount > 0) {
      // Company absorbs this portion itself (e.g. a full water bill, or the
      // shortfall a tenant didn't cover) — a real cost, not a pass-through,
      // so it counts toward netProfit. No money moves yet: it leaves the cash box or the bank
      // when the utility office is paid, so there is no method to write here.
      await tx.transaction.create({
        data: {
          ...written,
          propertyId,
          type: "UTILITY_EXPENSE",
          direction: "OUTGOING",
          amount: companyAmount,
          method: null,
          unitId: bill.unitId,
          utilityBillId: billId,
          date: paidDate,
        },
      });
    }
  });

  const returnTo = str(formData, "returnTo") ?? `/properties/${propertyId}`;
  revalidatePath(returnTo);
  const receiptLeaseId = (await prisma.transaction.findFirst({
    where: { paymentReceiptId, direction: "INCOMING", tenantLeaseId: { not: null } }, select: { tenantLeaseId: true },
  }))?.tenantLeaseId;
  if (receiptLeaseId) {
    revalidatePath(`/${locale}/tenants/${receiptLeaseId}`);
    redirect({ href: `/tenants/${receiptLeaseId}/receipts/${paymentReceiptId}?from=overdue&back=${encodeURIComponent(returnTo)}`, locale });
  }
  redirect({ href: returnTo, locale });
}

// Edits a bill in place — type, unit, amount, due date, who pays it and the
// meter reading — without disturbing the payments already recorded against
// it. Every way it can be refused comes back as a code (the dialog shows the
// translated message). Invoice edits refresh the open print dialog; other edits
// redirect back to their list.
//
// Refusals:
//  - amount dropping below paidAmount — that money is already in the ledger,
//    so a lower amount would understate what was collected;
//  - a unit that isn't part of this bill's property (bills move unit, never
//    property).
export async function updateUtilityBill(
  formData: FormData,
  invoice?: { leaseId: string; month: string; quickEdit?: true },
): Promise<UtilityBillActionResult> {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const billId = str(formData, "billId");
  const propertyId = str(formData, "propertyId");
  const type = readUtilityType(formData.get("type"));
  const unitId = str(formData, "unitId");
  const amount = str(formData, "amount");
  const dueDate = str(formData, "dueDate");
  if (!billId || !propertyId || !amount || !Number.isFinite(Number(amount)) || Number(amount) < 0 || !dueDate) {
    return { ok: false, error: "missingFields" };
  }
  // Same two company rules as addUtilityBill, re-applied server-side here
  // (stale/tampered form can't make a WATER bill tenant-paid, or smuggle a
  // meter reading onto a gas bill).
  const paidByCompany = type === "WATER" ? true : formData.get("paidByCompany") === "true";
  const meterReadingRaw = type === "ELECTRICITY" ? str(formData, "meterReading") : null;
  const meterReading = meterReadingRaw ? Number(meterReadingRaw) : null;
  const previousRaw = str(formData, "previousMeterReadingOverride");
  const previousMeterReadingOverride = type !== "ELECTRICITY" || previousRaw == null ? null : Number(previousRaw);
  // Forms without a meter field (invoice quick edit) leave the bill's meter as it was.
  const submittedMeterLabel = formData.has("meterLabel") ? readMeterLabel(type, formData.get("meterLabel")) : undefined;
  const returnTo = str(formData, "returnTo") ?? `/properties/${propertyId}`;

  const month = dueDate.slice(0, 7);
  // Set inside the transaction below; the cast stops TypeScript from narrowing it to null.
  let auditBefore = null as { type: string; amount: number; dueDate: Date; unitId: string | null; paidByCompany: boolean; meterReading: number | null } | null;
  const problem = await prisma.$transaction(async (tx) => {
    const bill = await tx.utilityBill.findUnique({
      where: { id: billId },
      select: {
        unitId: true, propertyId: true, tenantLeaseId: true, month: true, dueDate: true,
        paidAmount: true, previousMeterReadingOverride: true, meterLabel: true, type: true, paidByCompany: true, amount: true, meterReading: true,
      },
    });
    // A service tax bill follows the rent and its rate; it is not edited by hand.
    if (!bill || bill.propertyId !== propertyId || bill.type === "SERVICE_TAX") return "notFound" as const;
    auditBefore = {
      type: bill.type, amount: Number(bill.amount), dueDate: bill.dueDate, unitId: bill.unitId,
      paidByCompany: bill.paidByCompany, meterReading: bill.meterReading == null ? null : Number(bill.meterReading),
    };
    let updatedAmount = amount;
    let updatedPayer = paidByCompany;
    if (invoice) {
      const lease = await tx.tenantLease.findUnique({
        where: { id: invoice.leaseId, status: "ACTIVE" },
        select: {
          unitId: true, startDate: true,
          utilityBillDefaults: { where: { type }, select: { amount: true } },
        },
      });
      if (!lease || !unitId || lease.unitId !== unitId || bill.unitId !== unitId ||
          (bill.tenantLeaseId != null && bill.tenantLeaseId !== invoice.leaseId) ||
          bill.month !== invoice.month || dhakaISO(bill.dueDate) < dhakaISO(lease.startDate)) return "notFound" as const;
      if (!isValidTransactionDate(dueDate) || !dueDate.startsWith(`${invoice.month}-`) ||
          dueDate < dhakaISO(lease.startDate)) return "missingFields" as const;
      if (invoice.quickEdit) {
        if (type !== bill.type || dueDate !== dhakaISO(bill.dueDate)) return "billChanged" as const;
        const fields = readUtilityBillFields(formData);
        if (lease.utilityBillDefaults[0]?.amount != null) {
          updatedAmount = bill.amount.toString();
        } else if (!fields) {
          return "invalidMeterReading" as const;
        } else {
          updatedAmount = fields.amount;
        }
        updatedPayer = bill.paidByCompany;
      }
    }
    if (unitId) {
      const unit = await tx.unit.findUnique({
        where: { id: unitId },
        select: { unitType: { select: { propertyId: true } } },
      });
      if (!unit || unit.unitType.propertyId !== propertyId) return "unitNotInProperty" as const;
    }
    const meterLabel = type !== "ELECTRICITY" ? null : submittedMeterLabel === undefined ? bill.meterLabel : submittedMeterLabel;
    const changesBillKey = month !== bill.month || type !== bill.type || unitId !== bill.unitId || meterLabel !== bill.meterLabel;
    if (unitId && (changesBillKey || dueDate !== dhakaISO(bill.dueDate))) {
      const lease = await tx.tenantLease.findFirst({
        where: bill.tenantLeaseId && unitId === bill.unitId
          ? { id: bill.tenantLeaseId }
          : { unitId, startDate: { lte: new Date(`${dueDate}T23:59:59.999+06:00`) }, status: "ACTIVE" },
        orderBy: [{ startDate: "desc" }, { id: "asc" }],
        select: { id: true, unitId: true, startDate: true },
      });
      const entersLease = lease && dhakaISO(bill.dueDate) < dhakaISO(lease.startDate);
      if (lease && (changesBillKey || entersLease) &&
          await hasMonthlyTenantUtilityBill(tx, lease, month, [type], billId, meterLabel)) {
        return "utilityBillDuplicateMonth" as const;
      }
    }
    const previous = type !== "ELECTRICITY" || formData.has("previousMeterReadingOverride")
      ? previousMeterReadingOverride
      : bill.previousMeterReadingOverride == null ? null : Number(bill.previousMeterReadingOverride);
    if (!validMeterReadings(meterReading, previous)) return "invalidMeterReading" as const;
    const paidAmount = Number(bill.paidAmount);
    if (Number(updatedAmount) < paidAmount) return "amountBelowPaid" as const;

    const update = await tx.utilityBill.updateMany({
      where: {
        id: billId, paidAmount: bill.paidAmount, amount: bill.amount, type: bill.type, unitId: bill.unitId,
        dueDate: bill.dueDate, paidByCompany: bill.paidByCompany, meterReading: bill.meterReading,
        previousMeterReadingOverride: bill.previousMeterReadingOverride, meterLabel: bill.meterLabel,
      },
      data: {
        type,
        unitId,
        ...(unitId !== bill.unitId ? { tenantLeaseId: null } : {}),
        month,
        dueDate: new Date(dueDate),
        amount: updatedAmount,
        paidByCompany: updatedPayer,
        meterReading,
        previousMeterReadingOverride: previous,
        meterLabel,
        // Rebuilt from what's settled against the NEW amount — a ৳2000 bill
        // already fully collected, edited down to ৳1000, is PAID rather than
        // an impossible overpaid PARTIAL.
        status: paidAmount >= Number(updatedAmount) ? "PAID" : paidAmount > 0 ? "PARTIAL" : "UNPAID",
      },
    });
    if (update.count !== 1) return "billChanged" as const;
    // The bill moved unit: its ledger rows move with it, otherwise unit and
    // transaction views would disagree about where this money sits (the
    // reimbursement follows whichever tenant is active on the new unit).
    if (unitId !== bill.unitId) {
      const lease = unitId
        ? await tx.tenantLease.findFirst({
            where: { unitId, status: "ACTIVE" },
            orderBy: { createdAt: "desc" },
            select: { id: true },
          })
        : null;
      await tx.transaction.updateMany({
        where: { utilityBillId: billId },
        data: { unitId: unitId ?? null, tenantLeaseId: lease?.id ?? null },
      });
    }
    return null;
  }, { isolationLevel: "Serializable" }).catch((error: unknown) => {
    if (isUtilityBillWriteConflict(error)) return "billChanged" as const;
    throw error;
  });
  if (problem) return { ok: false, error: problem };
  await recordAudit(user, {
    action: "utilityBill.update",
    entity: "UtilityBill",
    entityId: billId,
    propertyId,
    summary: `${type} bill: ৳${auditBefore?.amount ?? "?"} -> ৳${amount}`,
    details: { before: auditBefore, after: { type, amount, dueDate, unitId, paidByCompany } },
  });

  if (invoice) {
    revalidatePath(`/${locale}/rent/${invoice.leaseId}/invoice`);
    revalidatePath(`/${locale}/tenants/${invoice.leaseId}`);
    revalidatePath(`/${locale}/tenants/${invoice.leaseId}/invoice`);
    revalidatePath(`/${locale}/properties/${propertyId}`);
    revalidatePath(`/${locale}/utility-bills`);
    return { ok: true };
  }
  revalidatePath(returnTo);
  redirect({ href: returnTo, locale });
  // Unreachable — redirect() throws — but TypeScript can't see that through
  // next-intl's destructured navigation object, so the success path closes
  // here to keep the action's declared return type honest.
  return { ok: true };
}

// Deleting is only ever the correction of a bill nobody has paid for yet.
// Once money is recorded against it the row must stay as the history of
// that money — refused with a code (the dialog shows how much has already
// been collected) rather than deleted or thrown.
export async function deleteUtilityBill(formData: FormData): Promise<UtilityBillActionResult> {
  const user = await requireAdmin();
  const locale = await getLocale();
  const billId = str(formData, "billId");
  const propertyId = str(formData, "propertyId");
  if (!billId || !propertyId) return { ok: false, error: "missingFields" };
  const returnTo = str(formData, "returnTo") ?? `/properties/${propertyId}`;

  // Set inside the transaction below; the cast stops TypeScript from narrowing it to null.
  let auditBill = null as { type: string; month: string; amount: number; dueDate: Date; unitId: string | null } | null;
  const problem = await prisma.$transaction(async (tx) => {
    const bill = await tx.utilityBill.findUnique({
      where: { id: billId },
      select: {
        type: true,
        month: true,
        amount: true,
        dueDate: true,
        unitId: true,
        paidAmount: true,
        tenantLeaseId: true,
        transactions: { select: { id: true }, take: 1 },
        documents: { select: { id: true } },
      },
    });
    if (!bill) return "notFound" as const;
    if (Number(bill.paidAmount) > 0 || bill.transactions.length > 0) return "hasPayments" as const;
    auditBill = { type: bill.type, month: bill.month, amount: Number(bill.amount), dueDate: bill.dueDate, unitId: bill.unitId };
    // Attached file rows go with the bill — left alone they'd point at
    // nothing (the uploaded file itself stays in storage either way).
    if (bill.documents.length > 0) {
      await tx.document.deleteMany({ where: { utilityBillId: billId } });
    }
    await tx.utilityBill.delete({ where: { id: billId } });
    // This month's service charge is added automatically from what was remembered, so deleting
    // it has to forget the rate. Removing an older month leaves the rate as it is.
    if (bill.type === "SERVICE_TAX" && bill.tenantLeaseId && bill.month === dhakaTodayISO().slice(0, 7)) {
      await tx.tenantLease.update({ where: { id: bill.tenantLeaseId }, data: { serviceTaxPercent: null, serviceTaxFlatAmount: null } });
    }
    return null;
  });
  if (problem) return { ok: false, error: problem };
  await recordAudit(user, {
    action: "utilityBill.delete",
    entity: "UtilityBill",
    entityId: billId,
    propertyId,
    summary: `${auditBill?.type ?? ""} bill ${auditBill?.month ?? ""}: ৳${auditBill?.amount ?? "?"} deleted`,
    details: auditBill,
  });

  revalidatePath(returnTo);
  redirect({ href: returnTo, locale });
  // Unreachable — redirect() throws — but TypeScript can't see that through
  // next-intl's destructured navigation object, so the success path closes
  // here to keep the action's declared return type honest.
  return { ok: true };
}
