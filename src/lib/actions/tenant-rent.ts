"use server";

import { validReceiptRequestId } from "@/lib/receipt-request";
import { randomUUID } from "node:crypto";
import { dhakaISO, dhakaNow, dhakaTodayISO } from "@/lib/dhaka-time";
import { revalidatePath } from "next/cache";
import { getLocale, getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { redirect } from "@/i18n/navigation";
import { allocateRentPayment, buildRentLedger, overdueEntries, LEDGER_START_MONTH, RENT_DUE_DAY } from "@/lib/rent-ledger";
import { applyRentInstallment, isRentPaymentSettled } from "@/lib/payment-progress";
import {
  isPaymentMonth,
  paymentMonthDueDate,
  paymentMonthRange,
  previousPaymentMonth,
  resolvePaymentMonth,
} from "@/lib/payment-month";
import { localizedMutationPaths } from "@/lib/localized-revalidation";
import { buildRentArrearsReport } from "@/lib/rent-arrears-report";
import { requireCurrentUser, requireAdmin } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit";
import { removeFromReceiptCheck, type RemovedReceiptMoney } from "@/lib/receipt-check";
import type { Prisma } from "@/generated/prisma/client";
import { reversedPaymentState } from "@/lib/payment-reversal";
import { isValidTransactionDate } from "@/lib/transaction-edit";
import { isPastOrTodayDate } from "@/lib/money-input";
import { withRentActionFeedback } from "@/lib/rent-action-feedback";
import { saveOnce } from "@/lib/save-once";
import { readPaymentParts, splitByPart, type PaymentPart } from "@/lib/take-money";
import { allocateInvoicePayment, invoicePaymentSnapshot, reconcileInvoiceAllocation, type InvoicePaymentLine, type ReceiptCheckLine } from "@/lib/invoice-payment";
import { tenantUtilityArrearsWhere } from "@/lib/tenant-utility-arrears";
import { limitToPrintedBill, type RentBillPrintRow } from "@/lib/rent-bill-print";
import { hasMonthlyTenantUtilityBillAmong, prepareTenantUtilityBillRows, validateTenantUtilityBills } from "@/lib/utility-bill-entry";
import { numericRentRates, rentTermsDueAmount, resolveRentTermsForMonth } from "@/lib/rent-terms";
import { spreadRentPayment } from "@/lib/rent-overpayment";
import { addMonthsToMonthStr, leaseFallbackTerms, leaseStartedBy, multiMonthBalances } from "@/lib/rent-balances";

function str(formData: FormData, key: string) {
  const v = formData.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

function revalidateLocalizedPath(locale: string, path: string) {
  for (const localizedPath of localizedMutationPaths(locale, path)) {
    revalidatePath(localizedPath);
  }
}

export type RentPaymentEditErrorCode =
  | "beforeLeaseStart"
  | "missingFields"
  | "notFound"
  | "notEditable"
  | "invalidAmount"
  | "amountExceedsDue"
  | "invalidBillingMonth"
  | "monthAlreadyExists";

export type RentPaymentEditResult =
  | { ok: true }
  | { ok: false; error: RentPaymentEditErrorCode };

export type RentPaymentDeleteErrorCode = "missingFields" | "notFound" | "notEditable";

export type RentPaymentDeleteResult =
  | { ok: true }
  | { ok: false; error: RentPaymentDeleteErrorCode };

export type RentArrearsCreateErrorCode =
  | "missingFields"
  | "invalidRange"
  | "currentOrFutureMonth"
  | "beforeLeaseStart"
  | "notFound";

export type RentArrearsCreateResult =
  | { ok: true }
  | { ok: false; error: RentArrearsCreateErrorCode };

export type HistoricalRentCorrectionErrorCode =
  | "missingFields"
  | "invalidMonth"
  | "beforeLeaseStart"
  | "futureMonth"
  | "invalidAmount"
  | "notFound"
  | "settledMonths";

export type HistoricalRentCorrectionResult =
  | { ok: true }
  | { ok: false; error: HistoricalRentCorrectionErrorCode };

// Repairs a rent that was accidentally configured as zero (or otherwise
// incorrectly) from a historical month. Missing past-month rows are created,
// while existing untouched UNPAID rows are recalculated. Any month that has
// money or an adjustment recorded is protected and makes the whole operation
// fail atomically so payment history can never be silently rewritten.
export async function correctHistoricalRent(formData: FormData): Promise<HistoricalRentCorrectionResult> {
  await requireCurrentUser();
  const locale = await getLocale();
  const tenantLeaseId = str(formData, "tenantLeaseId");
  const effectiveMonth = str(formData, "effectiveMonth");
  const monthlyRentRaw = str(formData, "monthlyRentAmount");
  const returnTo = str(formData, "returnTo") ?? (tenantLeaseId ? `/tenants/${tenantLeaseId}` : "/tenants");
  if (!tenantLeaseId || !effectiveMonth || !monthlyRentRaw) return { ok: false, error: "missingFields" };
  if (!isPaymentMonth(effectiveMonth)) return { ok: false, error: "invalidMonth" };

  const currentMonth = dhakaTodayISO().slice(0, 7);
  if (effectiveMonth > currentMonth) return { ok: false, error: "futureMonth" };
  const monthlyRentAmount = Number(monthlyRentRaw);
  if (!Number.isFinite(monthlyRentAmount) || monthlyRentAmount <= 0) {
    return { ok: false, error: "invalidAmount" };
  }

  const result = await prisma.$transaction(async (tx) => {
    const lease = await tx.tenantLease.findUnique({
      where: { id: tenantLeaseId },
      include: { rentRates: { orderBy: { effectiveMonth: "asc" } } },
    });
    if (!lease) return { error: "notFound" as const };

    const leaseStartMonth = dhakaISO(lease.startDate).slice(0, 7);
    if (effectiveMonth < leaseStartMonth) return { error: "beforeLeaseStart" as const };

    const fallbackTerms = leaseFallbackTerms(lease);
    const rates = numericRentRates(lease.rentRates);
    const existingTerms = resolveRentTermsForMonth(fallbackTerms, rates, effectiveMonth);
    const correctedTerms = { ...existingTerms, monthlyRentAmount };
    const correctedDueAmount = rentTermsDueAmount(correctedTerms);
    const nextRate = lease.rentRates.find((rate) => rate.effectiveMonth > effectiveMonth);
    const affectedEndMonth = nextRate
      ? previousPaymentMonth(nextRate.effectiveMonth)
      : currentMonth;

    const affectedPayments = await tx.rentPayment.findMany({
      where: {
        tenantLeaseId,
        month: { gte: effectiveMonth, lte: affectedEndMonth },
      },
      select: {
        status: true,
        paidAmount: true,
        transactions: { select: { id: true }, take: 1 },
        downpaymentAdjustments: { select: { id: true }, take: 1 },
      },
    });
    const hasProtectedPayment = affectedPayments.some(
      (payment) =>
        payment.status !== "UNPAID" ||
        Number(payment.paidAmount) > 0 ||
        payment.transactions.length > 0 ||
        payment.downpaymentAdjustments.length > 0
    );
    if (hasProtectedPayment) return { error: "settledMonths" as const };

    const hasEarlierRate = lease.rentRates.some((rate) => rate.effectiveMonth < effectiveMonth);
    if (effectiveMonth > leaseStartMonth && !hasEarlierRate) {
      await tx.tenantRentRate.upsert({
        where: { tenantLeaseId_effectiveMonth: { tenantLeaseId, effectiveMonth: leaseStartMonth } },
        update: {},
        create: {
          tenantLeaseId,
          effectiveMonth: leaseStartMonth,
          monthlyRentAmount: lease.monthlyRentAmount,
          serviceChargeType: lease.serviceChargeType,
          serviceChargeValue: lease.serviceChargeValue,
        },
      });
    }

    await tx.tenantRentRate.upsert({
      where: { tenantLeaseId_effectiveMonth: { tenantLeaseId, effectiveMonth } },
      update: {
        monthlyRentAmount: monthlyRentRaw,
        serviceChargeType: correctedTerms.serviceChargeType,
        serviceChargeValue: correctedTerms.serviceChargeValue,
      },
      create: {
        tenantLeaseId,
        effectiveMonth,
        monthlyRentAmount: monthlyRentRaw,
        serviceChargeType: correctedTerms.serviceChargeType,
        serviceChargeValue: correctedTerms.serviceChargeValue,
      },
    });

    await tx.rentPayment.updateMany({
      where: {
        tenantLeaseId,
        month: { gte: effectiveMonth, lte: affectedEndMonth },
      },
      data: { dueAmount: correctedDueAmount },
    });

    const lastHistoricalMonth = previousPaymentMonth(currentMonth);
    const historicalEndMonth = affectedEndMonth < lastHistoricalMonth ? affectedEndMonth : lastHistoricalMonth;
    const historicalMonths =
      effectiveMonth <= historicalEndMonth
        ? paymentMonthRange(effectiveMonth, historicalEndMonth, 240)
        : [];
    if (historicalMonths.length > 0) {
      const existingRows = await tx.rentPayment.findMany({
        where: { tenantLeaseId, month: { in: historicalMonths } },
        select: { month: true },
      });
      const existingMonths = new Set(existingRows.map((payment) => payment.month));
      await tx.rentPayment.createMany({
        data: historicalMonths
          .filter((month) => !existingMonths.has(month))
          .map((month) => ({
            tenantLeaseId,
            month,
            dueDate: paymentMonthDueDate(month, RENT_DUE_DAY),
            dueAmount: correctedDueAmount,
            paidAmount: 0,
            status: "UNPAID" as const,
            paidAt: null,
          })),
        skipDuplicates: true,
      });
    }

    if (!nextRate) {
      await tx.tenantLease.update({
        where: { id: tenantLeaseId },
        data: { monthlyRentAmount: monthlyRentRaw },
      });
    }

    return { correctedDueAmount };
  });

  if ("error" in result && result.error) return { ok: false, error: result.error };
  revalidateLocalizedPath(locale, returnTo);
  redirect({
    href: withRentActionFeedback(returnTo, "historicalRentCorrected", {
      month: effectiveMonth,
      amount: monthlyRentAmount,
    }),
    locale,
  });
  return { ok: true };
}

// Adds explicit UNPAID rows for historical months that predate the ledger
// cutover. Existing rows are never changed, so a paid/partial month cannot be
// accidentally reset. Once created, the normal overdue-payment flow can take
// one lump sum and apply it oldest-first across the selected months.
export async function createHistoricalRentArrears(formData: FormData): Promise<RentArrearsCreateResult> {
  await requireCurrentUser();
  const locale = await getLocale();
  const tenantLeaseId = str(formData, "tenantLeaseId");
  const startMonth = str(formData, "startMonth");
  const endMonth = str(formData, "endMonth");
  const returnTo = str(formData, "returnTo") ?? (tenantLeaseId ? `/tenants/${tenantLeaseId}` : "/tenants");
  if (!tenantLeaseId || !startMonth || !endMonth) return { ok: false, error: "missingFields" };

  let months: string[];
  try {
    months = paymentMonthRange(startMonth, endMonth, 36);
  } catch {
    return { ok: false, error: "invalidRange" };
  }

  const currentMonth = dhakaTodayISO().slice(0, 7);
  if (endMonth >= currentMonth) return { ok: false, error: "currentOrFutureMonth" };

  const lease = await prisma.tenantLease.findUnique({
    where: { id: tenantLeaseId },
    include: { rentRates: { orderBy: { effectiveMonth: "asc" } } },
  });
  if (!lease) return { ok: false, error: "notFound" };
  const leaseStartMonth = dhakaISO(lease.startDate).slice(0, 7);
  if (startMonth < leaseStartMonth) return { ok: false, error: "beforeLeaseStart" };

  const existing = await prisma.rentPayment.findMany({
    where: { tenantLeaseId, month: { in: months } },
    select: { month: true },
  });
  const existingMonths = new Set(existing.map((payment) => payment.month));
  const missingMonths = months.filter((month) => !existingMonths.has(month));
  if (missingMonths.length === 0) {
    revalidateLocalizedPath(locale, returnTo);
    redirect({ href: withRentActionFeedback(returnTo, "arrearsAlreadyExists"), locale });
    return { ok: true };
  }

  const rates = numericRentRates(lease.rentRates);
  await prisma.rentPayment.createMany({
    data: missingMonths.map((month) => ({
      tenantLeaseId,
      month,
      dueDate: paymentMonthDueDate(month, RENT_DUE_DAY),
      dueAmount: rentTermsDueAmount(resolveRentTermsForMonth(leaseFallbackTerms(lease), rates, month)),
      paidAmount: 0,
      status: "UNPAID" as const,
      paidAt: null,
    })),
    skipDuplicates: true,
  });

  revalidateLocalizedPath(locale, returnTo);
  revalidateLocalizedPath(locale, "/rent");
  redirect({
    href: withRentActionFeedback(returnTo, "arrearsAdded", {
      count: missingMonths.length,
      amount: missingMonths.reduce(
        (sum, month) => sum + rentTermsDueAmount(resolveRentTermsForMonth(leaseFallbackTerms(lease), rates, month)),
        0
      ),
    }),
    locale,
  });
  return { ok: true };
}

export type OlderRentDueResult =
  | { ok: true }
  | { ok: false; error: "invalid" | "notFound" | "tracked" | "exists" | "beforeLeaseStart" };

// Records an unpaid rent month that predates the ledger cutover (the app does not invent those),
// so it can be added to a bill and collected like any other due. Existing months are never touched.
export async function addOlderRentDue(tenantLeaseId: string, month: string, amount: number): Promise<OlderRentDueResult> {
  await requireCurrentUser();
  if (!isPaymentMonth(month) || !Number.isFinite(amount) || amount <= 0 || amount > 100_000_000 ||
      Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) return { ok: false, error: "invalid" };
  // From the cutover on, unpaid months already show up as dues by themselves.
  if (month >= LEDGER_START_MONTH) return { ok: false, error: "tracked" };
  const lease = await prisma.tenantLease.findUnique({
    where: { id: tenantLeaseId }, select: { startDate: true, status: true, unit: { select: { unitType: { select: { propertyId: true } } } } },
  });
  if (!lease || lease.status !== "ACTIVE") return { ok: false, error: "notFound" };
  if (month < dhakaISO(lease.startDate).slice(0, 7)) return { ok: false, error: "beforeLeaseStart" };
  const created = await prisma.rentPayment.createMany({
    data: [{
      tenantLeaseId, month, dueDate: paymentMonthDueDate(month, RENT_DUE_DAY), dueAmount: amount, paidAmount: 0,
      status: "UNPAID" as const, paidAt: null,
    }],
    skipDuplicates: true,
  });
  if (!created.count) return { ok: false, error: "exists" };
  const locale = await getLocale();
  for (const path of ["/rent", "/rent/arrears", "/rent/report", `/tenants/${tenantLeaseId}`, `/rent/${tenantLeaseId}/invoice`, `/tenants/${tenantLeaseId}/invoice`]) {
    revalidatePath(`/${locale}${path}`);
  }
  return { ok: true };
}

// Corrects one directly-recorded rent payment while keeping its monthly due
// row and cash-flow transaction in sync. Installments and downpayment
// adjustments have multiple audit entries, so they are deliberately refused
// here instead of silently rewriting only part of their history.
export async function updateTenantRentPayment(formData: FormData): Promise<RentPaymentEditResult> {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const rentPaymentId = str(formData, "rentPaymentId");
  const tenantLeaseId = str(formData, "tenantLeaseId");
  const amountRaw = str(formData, "amount");
  const dateRaw = str(formData, "date");
  const billingMonth = str(formData, "billingMonth");
  const returnTo = str(formData, "returnTo") ?? (tenantLeaseId ? `/tenants/${tenantLeaseId}` : "/rent");
  if (!rentPaymentId || !tenantLeaseId || !amountRaw || !dateRaw || !billingMonth) {
    return { ok: false, error: "missingFields" };
  }
  if (!isPaymentMonth(billingMonth) || billingMonth > dhakaTodayISO().slice(0, 7)) {
    return { ok: false, error: "invalidBillingMonth" };
  }

  const amount = Number(amountRaw);
  if (!Number.isFinite(amount) || amount <= 0 || !isValidTransactionDate(dateRaw) || dateRaw > dhakaTodayISO()) return { ok: false, error: "invalidAmount" };

  const methodRaw = formData.get("method");
  const method =
    methodRaw === "CASH" ||
    methodRaw === "BKASH" ||
    methodRaw === "NAGAD" ||
    methodRaw === "BANK" ||
    methodRaw === "BANK_CHECK" ||
    methodRaw === "OTHER"
      ? methodRaw
      : null;
  const paidDate = new Date(dateRaw);

  let changedReceiptId: string | null = null;
  // Set inside the transaction below; the cast stops TypeScript from narrowing it to null.
  let auditBefore = null as { month: string; dueAmount: number; paidAmount: number } | null;
  const problem = await prisma.$transaction(async (tx) => {
    const payment = await tx.rentPayment.findFirst({
      where: { id: rentPaymentId, tenantLeaseId },
      select: {
        month: true,
        dueAmount: true,
        paidAmount: true,
        transactions: { select: { id: true, paymentReceiptId: true } },
        downpaymentAdjustments: { select: { id: true }, take: 1 },
      },
    });
    if (!payment) return "notFound" as const;
    if (payment.transactions.length !== 1 || payment.downpaymentAdjustments.length > 0) {
      return "notEditable" as const;
    }
    if (amount > Number(payment.dueAmount)) return "amountExceedsDue" as const;
    auditBefore = { month: payment.month, dueAmount: Number(payment.dueAmount), paidAmount: Number(payment.paidAmount) };
    if (billingMonth !== payment.month) {
      const targetMonthPayment = await tx.rentPayment.findUnique({
        where: { tenantLeaseId_month: { tenantLeaseId, month: billingMonth } },
        select: { id: true },
      });
      if (targetMonthPayment) return "monthAlreadyExists" as const;
      const lease = await tx.tenantLease.findUnique({ where: { id: tenantLeaseId }, select: { startDate: true } });
      if (lease && billingMonth < dhakaISO(lease.startDate).slice(0, 7)) return "beforeLeaseStart" as const;
    }

    const status = amount >= Number(payment.dueAmount) ? "PAID" : "PARTIAL";
    await tx.rentPayment.update({
      where: { id: rentPaymentId },
      data: {
        month: billingMonth,
        dueDate: paymentMonthDueDate(billingMonth, RENT_DUE_DAY),
        paidAmount: amount,
        paidAt: paidDate,
        status,
      },
    });
    await tx.transaction.update({
      where: { id: payment.transactions[0].id },
      data: { amount, date: paidDate, method },
    });
    const receiptId = payment.transactions[0].paymentReceiptId;
    if (receiptId) {
      const check = await tx.rentBillReceiptCheck.findUnique({ where: { receiptId } });
      if (check) {
        const delta = Math.round((amount - Number(payment.paidAmount)) * 100);
        const lines = Array.isArray(check.lines) ? check.lines.map((line) => {
          if (line && typeof line === "object" && !Array.isArray(line) && line.id === payment.month && !line.utilityType) {
            return { ...line, id: billingMonth, paidCents: Math.round(amount * 100) };
          }
          return line;
        }) : undefined;
        await tx.rentBillReceiptCheck.update({ where: { receiptId }, data: {
          receivedCents: check.receivedCents + delta,
          ...(lines ? { lines } : {}),
        } });
      }
      changedReceiptId = receiptId;
    }
    return null;
  }, { isolationLevel: "Serializable" });
  if (problem) return { ok: false, error: problem };
  await recordAudit(user, {
    action: "rentPayment.update",
    entity: "RentPayment",
    entityId: rentPaymentId,
    summary: `Rent ${auditBefore?.month ?? ""}: ৳${auditBefore?.paidAmount ?? "?"} -> ৳${amount} (${billingMonth})`,
    details: { before: auditBefore, after: { month: billingMonth, amount, date: dateRaw, method }, tenantLeaseId },
  });
  if (changedReceiptId) revalidateLocalizedPath(locale, `/tenants/${tenantLeaseId}/receipts/${changedReceiptId}`);

  for (const path of new Set([returnTo, "/rent", "/rent/arrears", "/rent/report", "/reports/market", "/transactions", "/dashboard", "/tenants", `/tenants/${tenantLeaseId}`, `/tenants/${tenantLeaseId}/history`, `/tenants/${tenantLeaseId}/invoice`])) revalidateLocalizedPath(locale, path);
  redirect({ href: withRentActionFeedback(returnTo, "updated", { month: billingMonth, amount }), locale });
  return { ok: true };
}

const RECEIPT_BILL_PAYMENT_TYPES = ["UTILITY_REIMBURSEMENT_FROM_TENANT", "UTILITY_PROFIT_FROM_TENANT"] as const;

// Bill payments taken on the same receipt as a rent payment: shown before the rent is deleted,
// so the person can take them back too when the whole receipt was a mistake.
export async function receiptBillPayments(rentPaymentId: string, tenantLeaseId: string) {
  await requireAdmin();
  const rent = await prisma.transaction.findFirst({
    where: { rentPaymentId, tenantLeaseId, paymentReceiptId: { not: null } },
    select: { paymentReceiptId: true },
  });
  if (!rent?.paymentReceiptId) return [];
  const payments = await prisma.transaction.findMany({
    where: { paymentReceiptId: rent.paymentReceiptId, tenantLeaseId, utilityBillId: { not: null }, type: { in: [...RECEIPT_BILL_PAYMENT_TYPES] } },
    orderBy: { createdAt: "asc" },
    select: { id: true, amount: true, utilityBill: { select: { type: true, month: true } } },
  });
  return payments.flatMap((payment) => payment.utilityBill
    ? [{ id: payment.id, amount: Number(payment.amount), type: payment.utilityBill.type, month: payment.utilityBill.month }]
    : []);
}

// Takes back every bill payment on the receipt: each bill's "paid so far" goes down by that
// amount (as reverseUtilityPayment does for one payment) and the cash-flow entry is deleted.
async function reverseReceiptBillPayments(tx: Prisma.TransactionClient, receiptId: string, tenantLeaseId: string) {
  const payments = await tx.transaction.findMany({
    where: { paymentReceiptId: receiptId, tenantLeaseId, utilityBillId: { not: null }, type: { in: [...RECEIPT_BILL_PAYMENT_TYPES] } },
    select: { id: true, type: true, amount: true, date: true, method: true, utilityBillId: true },
  });
  const reversed = [];
  for (const payment of payments) {
    const utilityBillId = payment.utilityBillId!;
    // Extra money paid over the bill never counted toward its paid amount.
    if (payment.type !== "UTILITY_PROFIT_FROM_TENANT") {
      const bill = await tx.utilityBill.findUnique({ where: { id: utilityBillId }, select: { amount: true, paidAmount: true } });
      if (bill) {
        const next = reversedPaymentState(Number(bill.paidAmount), Number(payment.amount), Number(bill.amount));
        await tx.utilityBill.update({
          where: { id: utilityBillId },
          data: { paidAmount: next.paid, status: next.state === "PAID" ? "PAID" : next.state === "PARTIAL" ? "PARTIAL" : "UNPAID" },
        });
      }
    }
    await tx.transaction.delete({ where: { id: payment.id } });
    reversed.push({ ...payment, utilityBillId });
  }
  return reversed;
}

// Removes one mistaken, directly-recorded payment together with its matching
// cash-flow entry. Installments and downpayment adjustments retain their audit
// history and cannot be deleted from the tenant payment-history row.
export async function deleteTenantRentPayment(formData: FormData): Promise<RentPaymentDeleteResult> {
  const user = await requireAdmin();
  const locale = await getLocale();
  const rentPaymentId = str(formData, "rentPaymentId");
  const tenantLeaseId = str(formData, "tenantLeaseId");
  const returnTo = str(formData, "returnTo") ?? (tenantLeaseId ? `/tenants/${tenantLeaseId}` : "/rent");
  const alsoBills = formData.get("alsoBills") === "true";
  if (!rentPaymentId || !tenantLeaseId) return { ok: false, error: "missingFields" };

  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.rentPayment.findFirst({
      where: { id: rentPaymentId, tenantLeaseId },
      select: {
        month: true,
        dueAmount: true,
        paidAmount: true,
        transactions: { select: { id: true, amount: true, date: true, method: true, paymentReceiptId: true } },
        downpaymentAdjustments: { select: { id: true }, take: 1 },
      },
    });
    if (!payment) return "notFound" as const;
    if (payment.transactions.length !== 1 || payment.downpaymentAdjustments.length > 0) {
      return "notEditable" as const;
    }

    await tx.transaction.delete({ where: { id: payment.transactions[0].id } });
    await tx.rentPayment.delete({ where: { id: rentPaymentId } });

    const receiptId = payment.transactions[0].paymentReceiptId;
    const removed: RemovedReceiptMoney[] = [
      { id: payment.month, utility: false, cents: Math.round(Number(payment.transactions[0].amount) * 100) },
    ];
    // When the whole receipt was a mistake, the bill money taken on it goes too — otherwise it
    // stays counted as paid and can no longer be collected (see receiptBillPayments).
    const reversedBills = alsoBills && receiptId ? await reverseReceiptBillPayments(tx, receiptId, tenantLeaseId) : [];
    for (const bill of reversedBills) removed.push({ id: bill.utilityBillId, utility: true, cents: Math.round(Number(bill.amount) * 100) });

    // The receipt's own tally of what was received must not keep counting money just removed.
    await removeFromReceiptCheck(tx, receiptId, removed);
    return { month: payment.month, dueAmount: payment.dueAmount, paidAmount: payment.paidAmount, transaction: payment.transactions[0], reversedBills };
  }, { isolationLevel: "Serializable" }).catch((error: unknown) => {
    const code = error instanceof Error && "code" in error ? error.code : null;
    if (code === "P2025" || code === "P2034") return "notFound" as const;
    throw error;
  });
  if (typeof result === "string") return { ok: false, error: result };
  const billTotal = result.reversedBills.reduce((sum, bill) => sum + Number(bill.amount), 0);
  await recordAudit(user, {
    action: "rentPayment.delete",
    entity: "RentPayment",
    entityId: rentPaymentId,
    summary: `Rent ${result.month}: ৳${result.paidAmount} deleted` +
      (result.reversedBills.length ? `, with ${result.reversedBills.length} bill payment(s) on the same receipt (৳${billTotal})` : ""),
    details: { ...result, tenantLeaseId },
  });

  if (result.reversedBills.length) {
    for (const path of ["/utility-bills", "/utility-bills/arrears", `/tenants/${tenantLeaseId}/invoice`]) revalidateLocalizedPath(locale, path);
  }
  revalidateLocalizedPath(locale, returnTo);
  redirect({ href: withRentActionFeedback(returnTo, "deleted", { month: result.month }), locale });
  return { ok: true };
}

// Records rent for the explicitly selected billing month — either as a normal
// cash/mobile-banking payment (creates an INCOMING Transaction), or as an
// adjustment against the tenant's own downpayment/advance balance (creates a
// DownpaymentAdjustment ledger row and decrements TenantLease.currentDownpaymentBalance
// instead, since no new money actually moved). Both modes write to the same
// RentPayment row for the month via upsert — RentPayment's unique key is just
// (tenantLeaseId, month), no nullable column involved, so upsert is safe here
// (unlike OwnerRentPayment's unitId-nullable case elsewhere in this codebase).
export async function recordTenantRentPayment(formData: FormData) {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const propertyId = formData.get("propertyId") as string;
  const tenantLeaseId = formData.get("tenantLeaseId") as string;
  if (!propertyId || !tenantLeaseId) throw new Error("Missing property or lease id");

  const dateStr = str(formData, "date");
  const amountStr = str(formData, "amount");
  if (!dateStr || !amountStr) throw new Error("Missing required payment fields");
  if (!isPastOrTodayDate(dateStr)) throw new Error("Invalid payment date");
  const amount = Number(amountStr);
  const month = resolvePaymentMonth(str(formData, "billingMonth"), dateStr);
  const paidDate = new Date(dateStr);
  const mode = formData.get("mode") === "downpaymentAdjustment" ? "downpaymentAdjustment" : "cash";

  // Money comes in one way or several; taking from the advance moves no money.
  const parts = mode === "cash" ? readPaymentParts(str(formData, "payments"), Math.round(amount * 100)) : [];
  if (!parts || !Number.isFinite(amount) || amount <= 0) return { ok: false as const, reason: "invalid" as const };
  const requestId = str(formData, "receiptRequestId");
  if (!validReceiptRequestId(requestId)) return { ok: false as const, reason: "invalid" as const };

  const lease = await prisma.tenantLease.findUnique({
    where: { id: tenantLeaseId },
    include: {
      rentRates: { orderBy: { effectiveMonth: "asc" } },
      unit: { select: { unitType: { select: { propertyId: true } } } },
    },
  });
  if (!lease || lease.unit.unitType.propertyId !== propertyId) throw new Error("Tenant lease not found");
  if (!leaseStartedBy(lease.startDate, month)) return { ok: false as const, reason: "beforeLeaseStart" as const };

  if (mode === "downpaymentAdjustment" && amount > Number(lease.currentDownpaymentBalance)) {
    throw new Error("Adjustment amount exceeds available downpayment balance");
  }

  // "Rent due" is rent + service charge bundled as one figure — one
  // RentPayment row, one collection action, one Transaction, regardless of
  // how it's settled (cash or downpayment adjustment).
  const rates = numericRentRates(lease.rentRates);
  const dueAmount = rentTermsDueAmount(resolveRentTermsForMonth(leaseFallbackTerms(lease), rates, month));
  const [monthYear, monthNumber] = month.split("-").map(Number);

  let recorded = true;
  await saveOnce(requestId, user.id, async (tx, entry) => {
    recorded = true;
    // Taking from the advance writes no Transaction, so its own row carries the form's id.
    if (requestId && await tx.downpaymentAdjustment.findUnique({ where: { id: requestId }, select: { id: true } })) return;
    // A second payment toward the same month ADDS to what's already paid (and
    // a fully settled month refuses more) — overwriting paidAmount while still
    // writing a fresh Transaction double-counted income and left the rent row
    // disagreeing with the ledger of money actually received.
    const existing = await tx.rentPayment.findUnique({
      where: { tenantLeaseId_month: { tenantLeaseId, month } },
      select: { paidAmount: true, dueAmount: true },
    });
    const alreadyPaid = existing ? Number(existing.paidAmount) : 0;
    // A stale/double-submitted form must not crash after the first request
    // already committed the payment. Treat it as an idempotent no-op; no
    // second Transaction or downpayment adjustment is written.
    if (existing && isRentPaymentSettled(Number(existing.dueAmount), alreadyPaid)) {
      recorded = false;
      return;
    }
    const monthDueAmount = existing ? Number(existing.dueAmount) : dueAmount;
    const { totalPaid, status } = applyRentInstallment({
      dueAmount: monthDueAmount,
      alreadyPaid,
      paymentAmount: amount,
      adjustedFromDownpayment: mode === "downpaymentAdjustment",
    });

    const rentPayment = await tx.rentPayment.upsert({
      where: { tenantLeaseId_month: { tenantLeaseId, month } },
      update: { paidAmount: totalPaid, status, paidAt: paidDate },
      create: {
        tenantLeaseId,
        month,
        // The month's real deadline, not the day the money arrived — otherwise
        // "paid on time" is true by construction for every payment.
        dueDate: new Date(monthYear, monthNumber - 1, RENT_DUE_DAY),
        dueAmount,
        paidAmount: totalPaid,
        status,
        paidAt: paidDate,
      },
    });

    if (mode === "downpaymentAdjustment") {
      await tx.downpaymentAdjustment.create({
        data: {
          id: entry.paymentReceiptId,
          tenantLeaseId,
          rentPaymentId: rentPayment.id,
          amountAdjusted: amount,
          reason: str(formData, "notes"),
        },
      });
      const taken = await tx.tenantLease.updateMany({
        where: { id: tenantLeaseId, currentDownpaymentBalance: { gte: amount } },
        data: { currentDownpaymentBalance: { decrement: amount } },
      });
      if (taken.count !== 1) throw new Error("Adjustment amount exceeds available downpayment balance");
    } else {
      for (const part of parts) await tx.transaction.create({
        data: {
          ...entry,
          propertyId,
          type: "RENT_RECEIVED_FROM_TENANT",
          direction: "INCOMING",
          amount: part.amountCents / 100,
          method: part.method,
          notes: part.reference,
          tenantLeaseId,
          rentPaymentId: rentPayment.id,
          date: paidDate,
        },
      });
    }
  });

  // Reachable from both the per-property page and the cross-property global
  // Tenants page — each redirects back to wherever it was submitted from.
  const returnTo = str(formData, "returnTo") ?? `/properties/${propertyId}`;
  revalidateLocalizedPath(locale, returnTo);
  redirect({
    href: withRentActionFeedback(returnTo, recorded ? "recorded" : "alreadyPaid", { month, amount }),
    locale,
  });
}

// Settles a tenant's back rent in one go — a lump sum applied oldest-month
// first across however many months are actually overdue (real RentPayment
// rows AND months nobody ever recorded, per rent-ledger.ts), same
// "one Transaction per covered month" pattern recordAdvanceRentPayment
// already uses for the opposite (future) direction. A tenant catching up on
// 3 months doesn't have to be paid off in 3 separate manual entries anymore
// — one amount here fills the oldest debt first, then the next, etc.,
// including a genuine partial on whichever month the money runs out on.
export async function getTenantUtilityArrears(tenantLeaseId: string, includeCurrentMonth = false) {
  await requireCurrentUser();
  const lease = await prisma.tenantLease.findUnique({
    where: { id: tenantLeaseId },
    select: { id: true, unitId: true, startDate: true, status: true, movedOutAt: true, endDate: true },
  });
  if (!lease) return [];
  const currentMonth = dhakaTodayISO().slice(0, 7);
  const cutoff = includeCurrentMonth ? addMonthsToMonthStr(currentMonth, 1) : currentMonth;
  const bills = await prisma.utilityBill.findMany({
    where: tenantUtilityArrearsWhere(lease, cutoff),
    orderBy: [{ month: "asc" }, { dueDate: "asc" }, { id: "asc" }],
    select: { id: true, type: true, month: true, dueDate: true, amount: true, paidAmount: true, meterLabel: true },
  });
  const multiMeter = bills.some((b) => b.type === "ELECTRICITY" && !b.meterLabel)
    && (await prisma.utilityBill.count({ where: { type: "ELECTRICITY", unitId: lease.unitId, meterLabel: { not: null } } })) > 0;
  const firstMeter = multiMeter ? (await getTranslations("Properties"))("meterFirstName") : null;
  return bills.map(({ amount, paidAmount, ...bill }) => ({
    ...bill, meterName: bill.meterLabel ?? (bill.type === "ELECTRICITY" ? firstMeter : null), remaining: Number(amount.minus(paidAmount)),
  })).filter((bill) => bill.remaining > 0);
}

export async function recordOverdueRentPayment(formData: FormData) {
  const locale = await getLocale();
  const user = await requireCurrentUser();
  const propertyId = str(formData, "propertyId");
  const tenantLeaseId = str(formData, "tenantLeaseId");
  const dateStr = str(formData, "date");
  const paymentAmount = Number(str(formData, "amount"));
  const utilityPayments = new Map<string, number>();
  for (const [key, value] of formData) {
    if (!key.startsWith("utilityPayment:") || value === "") continue;
    const billId = key.slice("utilityPayment:".length);
    const amount = typeof value === "string" ? Number(value) : NaN;
    if (!billId || !Number.isFinite(amount) || amount < 0 || utilityPayments.has(billId)) {
      return { ok: false as const, reason: "invalid" as const };
    }
    if (amount > 0) utilityPayments.set(billId, amount);
  }
  const today = dhakaTodayISO();
  if (!propertyId || !tenantLeaseId || !dateStr || !isValidTransactionDate(dateStr) ||
      dateStr > today || !Number.isFinite(paymentAmount) || paymentAmount < 0 || (paymentAmount === 0 && !utilityPayments.size)) {
    return { ok: false as const, reason: "invalid" as const };
  }

  const from = str(formData, "arrearsFrom");
  const to = str(formData, "arrearsTo");
  const period = isPaymentMonth(from) && isPaymentMonth(to) && from <= to && to <= today.slice(0, 7)
    ? { from, to }
    : null;
  if ((from || to) && !period) return { ok: false as const, reason: "invalid" as const };

  const invoiceMonth = str(formData, "invoiceMonth");
  const invoiceChoice = str(formData, "invoiceChoice");
  const reconciliation = invoiceChoice === "reconcile";
  // More than the bill: the person chose to keep the extra as rent for other months
  // (older dues first, then advance). The plan they saw is checked against a fresh one.
  const extraAdvance = invoiceMonth != null && invoiceChoice !== "rent" && str(formData, "extraAdvance") === "1";
  const printRevision = Number(str(formData, "printRevision"));
  const allocationInput = str(formData, "receiptAllocation");
  let manualAllocation: unknown;
  if (allocationInput != null) {
    try {
      manualAllocation = JSON.parse(allocationInput);
    } catch {
      return { ok: false as const, reason: "invalid" as const };
    }
  }
  const receivedCents = Math.round(paymentAmount * 100);
  if (reconciliation && (!invoiceMonth || !Number.isSafeInteger(printRevision) || printRevision < 0 || receivedCents > 2_147_483_647)) {
    return { ok: false as const, reason: "invalid" as const };
  }
  if (invoiceMonth && (!isPaymentMonth(invoiceMonth) || invoiceMonth > today.slice(0, 7) || period ||
      utilityPayments.size || !["all", "rent", "partial", "reconcile"].includes(invoiceChoice ?? "") ||
      !Number.isSafeInteger(Math.round(paymentAmount * 100)) ||
      !/^\d+(\.\d{1,2})?$/.test(str(formData, "amount") ?? ""))) {
    return { ok: false as const, reason: "invalid" as const };
  }

  const paidDate = new Date(dateStr);
  // How the money came: one way or several, adding up to rent and chosen bills together.
  const parts = readPaymentParts(str(formData, "payments"),
    receivedCents + [...utilityPayments.values()].reduce((sum, amount) => sum + Math.round(amount * 100), 0));
  if (!parts) return { ok: false as const, reason: "invalid" as const };

  const requestId = str(formData, "receiptRequestId");
  if (!validReceiptRequestId(requestId)) return { ok: false as const, reason: "invalid" as const };
  const paymentReceiptId = requestId ?? randomUUID();
  const expected = str(formData, "rentAllocation");
  let saved: boolean;
  try {
    saved = await prisma.$transaction(async (tx) => {
      if (requestId && await tx.transaction.findFirst({ where: {
        paymentReceiptId, tenantLeaseId, recordedByUserId: user.id,
      }, select: { id: true } })) return true;
      const lease = await tx.tenantLease.findUnique({
        where: { id: tenantLeaseId },
        include: {
          rentRates: { orderBy: { effectiveMonth: "asc" } },
          tenant: { select: { name: true } },
          unit: { select: { label: true, unitType: { select: { property: { select: { id: true, name: true, deletedAt: true } } } } } },
          rentPayments: { where: period ? { month: { gte: period.from, lte: period.to } } : undefined },
        },
      });
      if (!lease || lease.unit.unitType.property.id !== propertyId) return false;

      const rates = numericRentRates(lease.rentRates);
      const terms = leaseFallbackTerms(lease);
      const payments = lease.rentPayments.map((payment) => ({
        ...payment, dueAmount: Number(payment.dueAmount), paidAmount: Number(payment.paidAmount),
      }));
      const byMonth = new Map(payments.map((payment) => [payment.month, payment]));
      const property = lease.unit.unitType.property;
      // Match the monthly bill: earlier rent is collected from the arrears workflow.
      const invoiceEntries = invoiceMonth ? payments
        .filter((payment) => payment.month === invoiceMonth)
        .map(({ month, dueAmount, paidAmount }) => ({ month, dueAmount, paidAmount, gap: Math.max(0, dueAmount - paidAmount) })) : [];
      if (invoiceMonth && (lease.status !== "ACTIVE" || property.deletedAt)) return false;
      if (invoiceMonth && !byMonth.has(invoiceMonth) && invoiceMonth >= LEDGER_START_MONTH &&
          invoiceMonth >= dhakaISO(lease.startDate).slice(0, 7)) {
        const dueAmount = rentTermsDueAmount(resolveRentTermsForMonth(terms, rates, invoiceMonth));
        invoiceEntries.push({ month: invoiceMonth, gap: dueAmount, dueAmount, paidAmount: 0 });
      }
      // A printed bill may also carry chosen unpaid dues of earlier months; they are only used when the
      // printed bill lists them (see limitToPrintedBill below), so every other receipt stays one month.
      const earlierEntries = invoiceMonth && reconciliation ? overdueEntries(buildRentLedger(
        lease.startDate,
        (month) => rentTermsDueAmount(resolveRentTermsForMonth(terms, rates, month)),
        payments,
        dhakaNow(),
        RENT_DUE_DAY,
      )).filter((entry) => entry.month < invoiceMonth)
        .map(({ month, dueAmount, paidAmount, gap }) => ({ month, dueAmount, paidAmount, gap })) : [];
      const entries = invoiceMonth ? [...earlierEntries, ...invoiceEntries] : period
        ? (buildRentArrearsReport([{
            ...lease, ...terms, propertyId, propertyName: property.name,
            propertyDeleted: property.deletedAt != null, tenantName: lease.tenant.name,
            unitLabel: lease.unit.label, rentRates: rates,
            payments: payments.map((payment) => ({ ...payment, adjustments: [] })),
          }], period.from, period.to).rows[0]?.months ?? []).map((row) => ({
            month: row.month, gap: row.remaining, dueAmount: row.due, paidAmount: row.settled,
          }))
        : overdueEntries(buildRentLedger(
            lease.startDate,
            (month) => rentTermsDueAmount(resolveRentTermsForMonth(terms, rates, month)),
            payments,
            lease.status === "ACTIVE" ? dhakaNow() : (lease.movedOutAt ?? lease.endDate ?? dhakaNow()),
            RENT_DUE_DAY,
          ));
      const utilityWhere = tenantUtilityArrearsWhere(lease, today.slice(0, 7));
      const utilitySelect = { id: true, month: true, amount: true, paidAmount: true, type: true, dueDate: true } as const;
      const invoiceBills = invoiceMonth ? await tx.utilityBill.findMany({
        where: { ...utilityWhere, propertyId, month: { lte: invoiceMonth } },
        select: utilitySelect,
      }) : [];
      let allocations: ReturnType<typeof allocateRentPayment>;
      let advanceRows: { month: string; amountCents: number; remainingCents: number; dueCents: number; paymentId: string | null }[] = [];
      let expectedCents = 0;
      let receiptLines: ReceiptCheckLine[] = [];
      if (invoiceMonth) {
        let lines: InvoicePaymentLine[] = [
          ...entries.map(({ month, gap }) => ({ id: month, month, kind: "rent" as const, remainingCents: Math.round(gap * 100) })),
          ...invoiceBills.map((bill) => ({
            id: bill.id, month: bill.month, kind: "utility" as const,
            remainingCents: Math.round(Number(bill.amount.minus(bill.paidAmount)) * 100),
          })),
        ].filter(({ remainingCents }) => remainingCents > 0);
        if (reconciliation) {
          const printed = await tx.rentBillPrint.findFirst({
            where: { tenantLeaseId, month: invoiceMonth }, orderBy: { revision: "desc" },
          });
          if ((printed?.revision ?? 0) !== printRevision) return false;
          lines = printed ? limitToPrintedBill(lines, printed.rows as RentBillPrintRow[]) : lines.filter((line) => line.month === invoiceMonth);
        }
        if (str(formData, "invoiceSnapshot") !== invoicePaymentSnapshot(lines)) return false;
        const eligible = invoiceChoice === "rent" ? lines.filter((line) => line.kind === "rent" && line.month === invoiceMonth) : lines;
        const limit = eligible.reduce((sum, line) => sum + line.remainingCents, 0);
        expectedCents = limit;
        // Deposits only ever get adjusted, never topped up: money over the bill can only
        // become rent for other months, and only when the person asked for that.
        const extraCents = extraAdvance ? receivedCents - limit : 0;
        if (extraAdvance && extraCents <= 0) return false;
        const billCents = receivedCents - extraCents;
        if (reconciliation ? limit <= 0 || limit > 2_147_483_647 || billCents > limit
          : billCents > limit || (invoiceChoice !== "partial" && billCents !== limit)) return false;
        const appliedCents = Math.min(receivedCents, limit);
        const planned = reconciliation && manualAllocation !== undefined
          ? reconcileInvoiceAllocation(eligible, appliedCents, manualAllocation)
          : allocateInvoicePayment(eligible, appliedCents);
        if (!planned) return false;
        if (reconciliation) {
          const paidById = new Map(planned.map((line) => [line.id, line.paidCents]));
          const billsById = new Map(invoiceBills.map((bill) => [bill.id, bill]));
          receiptLines = eligible.map((line) => ({
            id: line.id, utilityType: billsById.get(line.id)?.type ?? null,
            dueDate: billsById.has(line.id) ? dhakaISO(billsById.get(line.id)!.dueDate) : null,
            expectedCents: line.remainingCents, paidCents: paidById.get(line.id) ?? 0,
          }));
        }
        allocations = planned.filter(({ kind }) => kind === "rent").map(({ month, remainingCents, paidCents }) => ({
          month, gap: remainingCents / 100, amount: paidCents / 100,
        }));
        if (extraCents > 0) {
          const paidNow = new Map(allocations.map(({ month, amount }) => [month, Math.round(amount * 100)]));
          const balances = multiMonthBalances(lease, today.slice(0, 7)).map((balance) => ({
            ...balance, remainingCents: balance.remainingCents - (paidNow.get(balance.month) ?? 0),
          }));
          const spread = spreadRentPayment(invoiceMonth, extraCents, balances);
          if (spread.leftoverCents > 0 || str(formData, "advancePlan") !== JSON.stringify(spread.rows)) return false;
          const byBalance = new Map(balances.map((balance) => [balance.month, balance]));
          advanceRows = spread.rows.map(({ month, amountCents }) => {
            const balance = byBalance.get(month)!;
            return { month, amountCents, remainingCents: balance.remainingCents, dueCents: balance.dueCents, paymentId: balance.payment?.id ?? null };
          });
        }
        for (const { id, kind, paidCents } of planned) {
          if (kind === "utility") utilityPayments.set(id, paidCents / 100);
        }
      } else {
        const total = entries.reduce((sum, entry) => sum + entry.gap, 0);
        if (paymentAmount > total) return false;
        allocations = allocateRentPayment(entries, paymentAmount);
        if (paymentAmount > 0 && (!allocations.length || expected !== JSON.stringify(allocations))) return false;
      }

      const utilityBills = invoiceMonth ? invoiceBills.filter((bill) => utilityPayments.has(bill.id))
        : utilityPayments.size ? await tx.utilityBill.findMany({
            where: { ...utilityWhere, propertyId, id: { in: [...utilityPayments.keys()] } },
            select: utilitySelect,
          }) : [];
      if (utilityBills.length !== utilityPayments.size || utilityBills.some((bill) =>
        !invoiceMonth && bill.amount.minus(bill.paidAmount).lt(utilityPayments.get(bill.id)!)
      )) return false;

      // The ways of paying are shared out over the charges in the order they are written below.
      const pieces = splitByPart([
        ...allocations.map(({ month, amount }) => ({ key: month, amountCents: Math.round(amount * 100) })),
        ...advanceRows.map(({ month, amountCents }) => ({ key: `advance:${month}`, amountCents })),
        ...utilityBills.map(({ id }) => ({ key: id, amountCents: Math.round(utilityPayments.get(id)! * 100) })),
      ], parts);
      const paidBy = new Map([...pieces].map(([charge, ways]) => [charge.key, ways]));
      const entriesByMonth = new Map(entries.map((entry) => [entry.month, entry]));
      for (const allocation of allocations) {
        const entry = entriesByMonth.get(allocation.month)!;
        const existing = byMonth.get(entry.month);
        const settled = Math.round(allocation.amount * 100) === Math.round(entry.gap * 100);
        const paidAmount = settled ? entry.dueAmount : entry.paidAmount + allocation.amount;
        const status = settled ? "PAID" : "PARTIAL";
        const rentPayment = existing
          ? await tx.rentPayment.update({
              where: { id: existing.id },
              data: { paidAmount, status, paidAt: paidDate },
            })
          : await tx.rentPayment.create({
              data: {
                tenantLeaseId, month: entry.month, dueDate: paymentMonthDueDate(entry.month, RENT_DUE_DAY),
                dueAmount: entry.dueAmount, paidAmount, status, paidAt: paidDate,
              },
            });
        for (const part of paidBy.get(allocation.month)!) await tx.transaction.create({
          data: {
            propertyId, type: "RENT_RECEIVED_FROM_TENANT", direction: "INCOMING",
            amount: part.amountCents / 100, method: part.method, notes: part.reference, tenantLeaseId, rentPaymentId: rentPayment.id,
            date: paidDate, recordedByUserId: user.id, paymentReceiptId,
          },
        });
      }
      for (const { month, amountCents, remainingCents, dueCents, paymentId } of advanceRows) {
        const amount = amountCents / 100;
        const status = amountCents === remainingCents ? "PAID" : "PARTIAL";
        const rentPayment = paymentId
          ? await tx.rentPayment.update({
              where: { id: paymentId },
              data: { paidAmount: { increment: amount }, paidAt: paidDate, status },
            })
          : await tx.rentPayment.create({
              data: {
                tenantLeaseId, month, dueDate: paymentMonthDueDate(month, RENT_DUE_DAY),
                dueAmount: dueCents / 100, paidAmount: amount, paidAt: paidDate, status,
              },
            });
        for (const part of paidBy.get(`advance:${month}`)!) await tx.transaction.create({
          data: {
            propertyId, type: "RENT_RECEIVED_FROM_TENANT", direction: "INCOMING",
            amount: part.amountCents / 100, method: part.method, notes: part.reference, tenantLeaseId, rentPaymentId: rentPayment.id,
            date: paidDate, recordedByUserId: user.id, paymentReceiptId,
          },
        });
      }
      for (const bill of utilityBills) {
        const amount = utilityPayments.get(bill.id)!;
        const gap = bill.amount.minus(bill.paidAmount);
        const settlesInvoiceBill = invoiceMonth && Math.round(Number(gap) * 100) === Math.round(amount * 100);
        const paidAmount = settlesInvoiceBill ? bill.amount : bill.paidAmount.plus(amount);
        await tx.utilityBill.update({
          where: { id: bill.id },
          data: { paidAmount, status: paidAmount.eq(bill.amount) ? "PAID" : "PARTIAL" },
        });
        for (const part of paidBy.get(bill.id)!) await tx.transaction.create({
          data: {
            propertyId, unitId: lease.unitId, tenantLeaseId, utilityBillId: bill.id,
            type: "UTILITY_REIMBURSEMENT_FROM_TENANT", direction: "INCOMING",
            amount: part.amountCents / 100, method: part.method, notes: part.reference, date: paidDate, recordedByUserId: user.id, paymentReceiptId,
          },
        });
      }
      if (reconciliation && invoiceMonth) {
        await tx.rentBillReceiptCheck.create({
          data: {
            receiptId: paymentReceiptId, tenantLeaseId, month: invoiceMonth,
            printRevision: printRevision || null, expectedCents, receivedCents, lines: receiptLines,
          },
        });
      }
      return true;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    // A concurrent payment may have changed or created a bill after the read.
    if (!(error instanceof Error && "code" in error && (error.code === "P2034" || error.code === "P2002"))) throw error;
    saved = !!requestId && !!await prisma.transaction.findFirst({ where: {
      paymentReceiptId, tenantLeaseId, recordedByUserId: user.id,
    }, select: { id: true } });
  }
  if (!saved) return { ok: false as const, reason: "changed" as const };

  const returnTo = str(formData, "returnTo") ?? `/properties/${propertyId}`;
  const returnUrl = new URL(returnTo, "http://local");
  const returnPath = returnUrl.pathname;
  for (const path of new Set([
    ...localizedMutationPaths(locale, returnPath),
    ...["/rent/arrears", "/rent/report", "/transactions", "/utility-bills", `/tenants/${tenantLeaseId}`, `/tenants/${tenantLeaseId}/invoice`].map((path) => `/${locale}${path}`),
  ])) revalidatePath(path);
  if (invoiceMonth) {
    const fromRentInvoice = returnPath === `/rent/${tenantLeaseId}/invoice`;
    const scoped = fromRentInvoice && returnUrl.searchParams.get("tenant") === "1";
    const embedded = fromRentInvoice && returnUrl.searchParams.get("embed") === "1";
    redirect({
      href: `/tenants/${tenantLeaseId}/receipts/${paymentReceiptId}?from=${fromRentInvoice ? "rent-invoice" : "invoice"}&month=${invoiceMonth}${scoped ? "&tenant=1" : ""}${embedded ? "&embed=1" : ""}`,
      locale,
    });
  }
  // Collecting arrears (from the arrears page or a tenant's profile) also ends on the money receipt.
  redirect({
    href: `/tenants/${tenantLeaseId}/receipts/${paymentReceiptId}?from=overdue&back=${encodeURIComponent(returnTo)}`,
    locale,
  });
}

const multiMonthLeaseInclude = {
  rentRates: true,
  rentPayments: { select: { id: true, month: true, dueAmount: true, paidAmount: true } },
  unit: { select: { unitType: { select: { property: { select: { id: true, deletedAt: true } } } } } },
} as const;


function findMultiMonthLease(id: string) {
  return prisma.tenantLease.findUnique({ where: { id }, include: multiMonthLeaseInclude });
}

export async function getMultiMonthRentOptions(tenantLeaseId: string) {
  await requireCurrentUser();
  const lease = await findMultiMonthLease(tenantLeaseId);
  if (!lease || lease.unit.unitType.property.deletedAt) return [];
  return multiMonthBalances(lease, dhakaTodayISO().slice(0, 7)).map(({ month, remainingCents }) => ({ month, remainingCents }));
}

function readCollectionPayments(input: string | null, key: "month" | "id") {
  let rows: unknown;
  try {
    rows = JSON.parse(input ?? "null");
  } catch {
    return null;
  }
  if (!Array.isArray(rows)) return null;
  const payments = new Map<string, { amountCents: number; remainingCents: number }>();
  for (const row of rows) {
    const id = row?.[key];
    if (typeof id !== "string" || !id || (key === "month" && !isPaymentMonth(id)) || payments.has(id) ||
        typeof row.amount !== "string" || !/^\d+(\.\d{1,2})?$/.test(row.amount) ||
        !Number.isSafeInteger(row.remainingCents)) return null;
    const amountCents = Math.round(Number(row.amount) * 100);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > row.remainingCents) return null;
    payments.set(id, { amountCents, remainingCents: row.remainingCents });
  }
  return payments;
}

export async function recordMultiMonthRentPayment(formData: FormData, newBills: FormData[] = []) {
  const user = await requireCurrentUser();
  const propertyId = str(formData, "propertyId");
  const tenantLeaseId = str(formData, "tenantLeaseId");
  const date = str(formData, "date");
  const today = dhakaTodayISO();
  const invalid = { ok: false, reason: "invalid" } as const;
  const changed = { ok: false, reason: "changed" } as const;
  const duplicate = { ok: false, reason: "utility", error: "utilityBillDuplicateMonth" } as const;
  if (!propertyId || !tenantLeaseId || !date || !isValidTransactionDate(date) || date > today) return invalid;

  const requested = readCollectionPayments(str(formData, "multiMonthPayments"), "month");
  const utilities = readCollectionPayments(str(formData, "multiMonthUtilities") ?? "[]", "id");
  const billingMonth = str(formData, "billingMonth");
  if (!requested || !utilities || requested.size > 36 || newBills.length > 36) return invalid;
  if (newBills.length && !isPaymentMonth(billingMonth)) return invalid;
  const validated = newBills.length ? validateTenantUtilityBills(billingMonth!, newBills) : null;
  if (validated && !validated.ok) return { ok: false, reason: "utility", error: validated.error } as const;
  const newUtilityPayments = newBills.map((bill) => {
    const value = str(bill, "received");
    return value == null ? 0 : /^\d+(\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 100) : NaN;
  });
  if (newUtilityPayments.some((cents) => !Number.isSafeInteger(cents)) ||
      (!requested.size && !utilities.size && !newUtilityPayments.some((cents) => cents > 0))) return invalid;

  // How the money came: one way or several, shared out over the charges in the order written below.
  const totalCents = [...requested.values(), ...utilities.values()].reduce((sum, row) => sum + row.amountCents, 0)
    + newUtilityPayments.reduce((sum, cents) => sum + cents, 0);
  const parts = readPaymentParts(str(formData, "payments"), totalCents);
  if (!parts) return invalid;

  const paidDate = new Date(date);
  const requestId = str(formData, "receiptRequestId");
  if (!validReceiptRequestId(requestId)) return { ok: false as const, reason: "invalid" as const };
  const paymentReceiptId = requestId ?? randomUUID();
  try {
    const saved = await prisma.$transaction(async (tx) => {
      if (requestId && await tx.transaction.findFirst({ where: {
        paymentReceiptId, tenantLeaseId, recordedByUserId: user.id,
      }, select: { id: true } })) return true;
      const lease = await tx.tenantLease.findUnique({
        where: { id: tenantLeaseId }, include: { ...multiMonthLeaseInclude, utilityBillDefaults: !!validated },
      });
      if (!lease || lease.unit.unitType.property.id !== propertyId || lease.unit.unitType.property.deletedAt) return false;
      const billRows = validated ? prepareTenantUtilityBillRows(lease, propertyId, billingMonth!, validated.bills) : [];
      if (!billRows || billRows.some((bill, index) => {
        const received = newUtilityPayments[index];
        return received > 0 && (bill.paidByCompany || received / 100 > Number(bill.amount));
      })) return false;
      if (billRows.length && await hasMonthlyTenantUtilityBillAmong(tx, lease, billingMonth!, billRows)) {
        return duplicate;
      }
      const selected = multiMonthBalances(lease, today.slice(0, 7)).flatMap((balance) => {
        const request = requested.get(balance.month);
        return request && request.remainingCents === balance.remainingCents
          ? [{ ...balance, amountCents: request.amountCents }]
          : [];
      });
      const utilityBills = utilities.size ? await tx.utilityBill.findMany({
        where: {
          ...tenantUtilityArrearsWhere(lease, addMonthsToMonthStr(today.slice(0, 7), 1)),
          propertyId,
          id: { in: [...utilities.keys()] },
        },
        select: { id: true, amount: true, paidAmount: true },
      }) : [];
      // Recheck each selected balance before writing any part of the payment.
      if (selected.length !== requested.size || utilityBills.length !== utilities.size ||
          utilityBills.some((bill) =>
            Math.round(Number(bill.amount.minus(bill.paidAmount)) * 100) !== utilities.get(bill.id)?.remainingCents
          )) return false;
      const newCharges = newUtilityPayments.map((amountCents) => ({ amountCents }));
      const billCharges = utilityBills.map((bill) => ({ bill, amountCents: utilities.get(bill.id)!.amountCents }));
      const pieces: Map<object, PaymentPart[]> = splitByPart<{ amountCents: number }>([...selected, ...billCharges, ...newCharges], parts);
      for (const charge of selected) {
        const { month, payment, amountCents, remainingCents, dueCents } = charge;
        const amount = amountCents / 100;
        const status = amountCents === remainingCents ? "PAID" : "PARTIAL";
        const rentPayment = payment
          ? await tx.rentPayment.update({
              where: { id: payment.id },
              data: { paidAmount: { increment: amount }, paidAt: paidDate, status },
            })
          : await tx.rentPayment.create({
              data: {
                tenantLeaseId, month, dueDate: paymentMonthDueDate(month, RENT_DUE_DAY),
                dueAmount: dueCents / 100, paidAmount: amount, paidAt: paidDate, status,
              },
            });
        for (const part of pieces.get(charge)!) await tx.transaction.create({
          data: {
            propertyId, tenantLeaseId, rentPaymentId: rentPayment.id, amount: part.amountCents / 100, method: part.method, notes: part.reference,
            type: "RENT_RECEIVED_FROM_TENANT", direction: "INCOMING", date: paidDate, recordedByUserId: user.id, paymentReceiptId,
          },
        });
      }
      for (const charge of billCharges) {
        const { bill } = charge;
        const { amountCents, remainingCents } = utilities.get(bill.id)!;
        const amount = amountCents / 100;
        const settled = amountCents === remainingCents;
        await tx.utilityBill.update({
          where: { id: bill.id },
          data: {
            paidAmount: settled ? bill.amount : bill.paidAmount.plus(amount),
            status: settled ? "PAID" : "PARTIAL",
          },
        });
        for (const part of pieces.get(charge)!) await tx.transaction.create({
          data: {
            propertyId, unitId: lease.unitId, tenantLeaseId, utilityBillId: bill.id, amount: part.amountCents / 100, method: part.method, notes: part.reference,
            type: "UTILITY_REIMBURSEMENT_FROM_TENANT", direction: "INCOMING", date: paidDate, recordedByUserId: user.id, paymentReceiptId,
          },
        });
      }
      for (const [index, row] of billRows.entries()) {
        const paidCents = newUtilityPayments[index];
        const paidAmount = paidCents / 100;
        const bill = await tx.utilityBill.create({
          data: {
            ...row,
            paidAmount,
            status: !paidCents ? "UNPAID" : paidAmount === Number(row.amount) ? "PAID" : "PARTIAL",
          },
        });
        for (const part of pieces.get(newCharges[index])!) await tx.transaction.create({
          data: {
            propertyId, unitId: lease.unitId, tenantLeaseId, utilityBillId: bill.id,
            amount: part.amountCents / 100, method: part.method, notes: part.reference,
            type: "UTILITY_REIMBURSEMENT_FROM_TENANT", direction: "INCOMING", date: paidDate,
            recordedByUserId: user.id, paymentReceiptId,
          },
        });
      }
      return true;
    }, { isolationLevel: "Serializable" });
    if (saved === duplicate) return duplicate;
    if (!saved) return changed;
  } catch (error) {
    if (error instanceof Error && "code" in error && (error.code === "P2034" || error.code === "P2002")) {
      const replay = requestId && await prisma.transaction.findFirst({ where: { paymentReceiptId, tenantLeaseId, recordedByUserId: user.id }, select: { id: true } });
      if (!replay) return changed;
    } else throw error;
  }

  const locale = await getLocale();
  const returnTo = str(formData, "returnTo") ?? "/rent";
  for (const path of new Set([
    new URL(returnTo, "http://local").pathname,
    "/dashboard", "/rent", "/rent/arrears", "/rent/report", "/reports/market", "/transactions", "/tenants", "/utility-bills",
    `/properties/${propertyId}`, `/tenants/${tenantLeaseId}`, `/tenants/${tenantLeaseId}/invoice`, `/tenants/${tenantLeaseId}/history`,
  ])) revalidateLocalizedPath(locale, path);
  const returnUrl = new URL(returnTo, "http://local");
  const embeddedInvoice = returnUrl.pathname === `/rent/${tenantLeaseId}/invoice` && returnUrl.searchParams.get("embed") === "1";
  if (returnUrl.pathname === "/rent" || embeddedInvoice) {
    const month = returnUrl.searchParams.get("month");
    const scopedToTenant = returnUrl.searchParams.get("tenant") === (embeddedInvoice ? "1" : tenantLeaseId);
    redirect({
      href: `/tenants/${tenantLeaseId}/receipts/${paymentReceiptId}?from=${embeddedInvoice ? "rent-invoice" : "rent"}${isPaymentMonth(month) ? `&month=${month}` : ""}${scopedToTenant ? "&tenant=1" : ""}${embeddedInvoice ? "&embed=1" : ""}`,
      locale,
    });
  }
  const feedback = utilities.size || newBills.length || str(formData, "collectionMode") === "single" ? "invoicePaid" : "multiMonth";
  redirect({ href: withRentActionFeedback(returnTo, feedback, { count: requested.size, amount: totalCents / 100 }), locale });
}

// A tenant sometimes pays several months of rent in one go (any number of
// months, not just round numbers — 1, 7, 9, whatever they hand over)
// instead of monthly. We create one RentPayment PER covered month so each
// month's due/paid status and report bucket stay individually correct. Each
// also has its own Transaction dated on the real payment date: the dashboard
// remains cash-basis while reports attribute tenant rent to RentPayment.month.
// What the company later pays the
// property owner (OwnerRentPayment) is a fully independent monthly ledger
// already decoupled from this — lump-sum-in, monthly-out (or vice versa)
// just falls out naturally with no extra code.
export async function recordAdvanceRentPayment(formData: FormData) {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const propertyId = formData.get("propertyId") as string;
  const tenantLeaseId = formData.get("tenantLeaseId") as string;
  if (!propertyId || !tenantLeaseId) throw new Error("Missing property or lease id");

  const startMonth = str(formData, "startMonth");
  const monthsCountStr = str(formData, "monthsCount");
  const dateStr = str(formData, "date");
  if (!startMonth || !monthsCountStr || !dateStr) throw new Error("Missing required advance payment fields");

  const monthsCount = Number(monthsCountStr);
  if (!Number.isInteger(monthsCount) || monthsCount < 1 || monthsCount > 36) {
    throw new Error("Invalid advance rent duration");
  }
  if (!isPastOrTodayDate(dateStr)) throw new Error("Invalid payment date");
  const paidDate = new Date(dateStr);

  const requestId = str(formData, "receiptRequestId");
  if (!validReceiptRequestId(requestId)) return { ok: false as const, reason: "changed" as const };

  const lease = await prisma.tenantLease.findUnique({
    where: { id: tenantLeaseId },
    include: {
      rentRates: { orderBy: { effectiveMonth: "asc" } },
      unit: { select: { unitType: { select: { propertyId: true } } } },
    },
  });
  if (!lease || lease.unit.unitType.propertyId !== propertyId) throw new Error("Tenant lease not found");
  if (!leaseStartedBy(lease.startDate, startMonth)) return { ok: false as const, reason: "beforeLeaseStart" as const };

  const advanceRates = numericRentRates(lease.rentRates);
  const months = Array.from({ length: monthsCount }, (_, i) => addMonthsToMonthStr(startMonth, i));

  let recordedCents = 0;
  let mismatch = false;
  await saveOnce(requestId, user.id, async (tx, entry) => {
    const recorded = new Map((await tx.rentPayment.findMany({
      where: { tenantLeaseId, month: { in: months } }, select: { month: true, dueAmount: true, paidAmount: true },
    })).map((payment) => [payment.month, payment]));
    // Months that are already (partly) paid only take the remaining gap —
    // re-collecting the full amount would double-count the income.
    const charges = months.flatMap((month) => {
      const existing = recorded.get(month);
      const dueAmount = existing ? Number(existing.dueAmount)
        : rentTermsDueAmount(resolveRentTermsForMonth(leaseFallbackTerms(lease), advanceRates, month));
      const amountCents = Math.round((dueAmount - Number(existing?.paidAmount ?? 0)) * 100);
      return amountCents > 0 ? [{ month, dueAmount, amountCents }] : [];
    });
    recordedCents = charges.reduce((sum, charge) => sum + charge.amountCents, 0);
    // The ways of paying must make up exactly what these months still owe.
    const parts = readPaymentParts(str(formData, "payments"), recordedCents);
    mismatch = !parts;
    if (!parts) return;
    const pieces = splitByPart(charges, parts);
    for (const charge of charges) {
      const { month, dueAmount } = charge;
      const rentPayment = await tx.rentPayment.upsert({
        where: { tenantLeaseId_month: { tenantLeaseId, month } },
        update: { dueAmount, paidAmount: dueAmount, status: "PAID", paidAt: paidDate },
        create: {
          tenantLeaseId, month, dueDate: paymentMonthDueDate(month, RENT_DUE_DAY),
          dueAmount, paidAmount: dueAmount, status: "PAID", paidAt: paidDate,
        },
      });
      for (const part of pieces.get(charge)!) await tx.transaction.create({
        data: {
          ...entry, propertyId, type: "RENT_RECEIVED_FROM_TENANT", direction: "INCOMING",
          amount: part.amountCents / 100, method: part.method, tenantLeaseId, rentPaymentId: rentPayment.id, date: paidDate,
          notes: [str(formData, "notes"), part.reference].filter(Boolean).join(" · ") || null,
        },
      });
    }
  });
  if (mismatch) return { ok: false as const, reason: "changed" as const };

  const returnTo = str(formData, "returnTo") ?? `/properties/${propertyId}`;
  revalidateLocalizedPath(locale, returnTo);
  redirect({
    href: withRentActionFeedback(returnTo, "advance", { amount: recordedCents / 100, count: monthsCount }),
    locale,
  });
}
