"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit";
import { localizedMutationPaths } from "@/lib/localized-revalidation";
import { reversedPaymentState } from "@/lib/payment-reversal";
import { removeFromReceiptCheck } from "@/lib/receipt-check";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import type { Prisma } from "@/generated/prisma/client";

export type PaymentReversalErrorCode = "missingFields" | "notFound" | "notReversible";
export type PaymentReversalResult = { ok: true } | { ok: false; error: PaymentReversalErrorCode };

const UTILITY_PAYMENT_TYPES = ["UTILITY_REIMBURSEMENT_FROM_TENANT", "UTILITY_PROFIT_FROM_TENANT", "UTILITY_EXPENSE"] as const;

function str(formData: FormData, key: string) {
  const v = formData.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

async function refresh(paths: string[]) {
  const locale = await getLocale();
  for (const path of new Set(paths.flatMap((p) => localizedMutationPaths(locale, p)))) revalidatePath(path);
}

// Takes one mistaken salary payment back: the cash-flow entry is deleted and the month's
// "paid so far" goes down by that amount, so the salary shows as owed again.
export async function reverseSalaryPayment(formData: FormData): Promise<PaymentReversalResult> {
  const user = await requireAdmin();
  const transactionId = str(formData, "transactionId");
  if (!transactionId) return { ok: false, error: "missingFields" };

  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.transaction.findUnique({
      where: { id: transactionId },
      select: { type: true, amount: true, date: true, method: true, propertyId: true, payrollRecordId: true },
    });
    if (!payment) return "notFound" as const;
    if (payment.type !== "PAYROLL_EXPENSE" || !payment.payrollRecordId) return "notReversible" as const;

    const record = await tx.payrollRecord.findUnique({
      where: { id: payment.payrollRecordId },
      select: { id: true, amountPaid: true, dueAmount: true },
    });
    if (!record) return "notFound" as const;

    const next = reversedPaymentState(
      Number(record.amountPaid),
      Number(payment.amount),
      Number(record.dueAmount ?? record.amountPaid)
    );
    const latestOther = await tx.transaction.findFirst({
      where: { payrollRecordId: record.id, NOT: { id: transactionId } },
      orderBy: { date: "desc" },
      select: { date: true },
    });
    await tx.payrollRecord.update({
      where: { id: record.id },
      data: {
        amountPaid: next.paid,
        status: next.state === "PAID" ? "PAID" : next.state === "PARTIAL" ? "PARTIAL" : "PENDING",
        paidAt: next.state === "NONE" ? null : (latestOther?.date ?? null),
      },
    });
    await tx.transaction.delete({ where: { id: transactionId } });
    return { payment, recordId: record.id, paidBefore: Number(record.amountPaid), paidAfter: next.paid };
  }, { isolationLevel: "Serializable" });

  if (typeof result === "string") return { ok: false, error: result };
  await recordAudit(user, {
    action: "salaryPayment.reverse",
    entity: "PayrollRecord",
    entityId: result.recordId,
    propertyId: result.payment.propertyId,
    summary: `Salary payment ৳${result.payment.amount} reversed (paid ৳${result.paidBefore} -> ৳${result.paidAfter})`,
    details: { transactionId, payment: result.payment, paidBefore: result.paidBefore, paidAfter: result.paidAfter },
  });
  await refresh(["/transactions", "/employees"]);
  return { ok: true };
}

// Takes one mistaken utility payment back (the tenant's share, the company's share or the
// extra paid over the bill). The bill's "paid so far" goes down by the part that counted
// toward the bill, so it shows as owed again. If it came in through a printed rent bill's
// receipt, that receipt's own tally goes down too.
export async function reverseUtilityPayment(formData: FormData): Promise<PaymentReversalResult> {
  const user = await requireAdmin();
  const transactionId = str(formData, "transactionId");
  if (!transactionId) return { ok: false, error: "missingFields" };

  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.transaction.findUnique({
      where: { id: transactionId },
      select: { type: true, amount: true, date: true, method: true, propertyId: true, utilityBillId: true, paymentReceiptId: true },
    });
    if (!payment) return "notFound" as const;
    if (!(UTILITY_PAYMENT_TYPES as readonly string[]).includes(payment.type) || !payment.utilityBillId) {
      return "notReversible" as const;
    }
    // Extra money paid over the bill never counted toward its paid amount.
    if (payment.type !== "UTILITY_PROFIT_FROM_TENANT") {
      const bill = await tx.utilityBill.findUnique({
        where: { id: payment.utilityBillId },
        select: { amount: true, paidAmount: true },
      });
      if (!bill) return "notFound" as const;
      const next = reversedPaymentState(Number(bill.paidAmount), Number(payment.amount), Number(bill.amount));
      await tx.utilityBill.update({
        where: { id: payment.utilityBillId },
        data: { paidAmount: next.paid, status: next.state === "PAID" ? "PAID" : next.state === "PARTIAL" ? "PARTIAL" : "UNPAID" },
      });
    }
    await tx.transaction.delete({ where: { id: transactionId } });
    // A payment on a printed bill's receipt is taken off that receipt's tally too.
    await removeFromReceiptCheck(tx, payment.paymentReceiptId, [
      { id: payment.utilityBillId, utility: true, cents: Math.round(Number(payment.amount) * 100) },
    ]);
    return { payment };
  }, { isolationLevel: "Serializable" });

  if (typeof result === "string") return { ok: false, error: result };
  await recordAudit(user, {
    action: "utilityPayment.reverse",
    entity: "UtilityBill",
    entityId: result.payment.utilityBillId,
    propertyId: result.payment.propertyId,
    summary: `${result.payment.type} ৳${result.payment.amount} reversed`,
    details: { transactionId, payment: result.payment },
  });
  await refresh(["/transactions", "/utility-bills", "/utility-bills/arrears"]);
  return { ok: true };
}

// Takes `amount` off a rent month's "paid so far" after its entry has been deleted, so the month
// shows as owed again. A month paid ahead that has nothing left on it is dropped altogether: it is
// not due yet, and an unpaid row for it would read as one.
async function takeOffRentMonth(tx: Prisma.TransactionClient, rentPaymentId: string, amount: number) {
  const rent = await tx.rentPayment.findUnique({
    where: { id: rentPaymentId },
    select: {
      month: true, dueAmount: true, paidAmount: true, paidAt: true,
      transactions: { orderBy: { date: "desc" }, take: 1, select: { date: true } },
      _count: { select: { transactions: true, downpaymentAdjustments: true } },
    },
  });
  if (!rent) return null;
  const next = reversedPaymentState(Number(rent.paidAmount), amount, Number(rent.dueAmount));
  const nothingLeft = next.state === "NONE" && rent._count.transactions === 0 && rent._count.downpaymentAdjustments === 0;
  if (nothingLeft && rent.month > dhakaTodayISO().slice(0, 7)) {
    await tx.rentPayment.delete({ where: { id: rentPaymentId } });
  } else {
    await tx.rentPayment.update({
      where: { id: rentPaymentId },
      data: {
        paidAmount: next.paid,
        status: next.state === "NONE" ? "UNPAID" : next.state,
        paidAt: next.state === "NONE" ? null : (rent.transactions[0]?.date ?? rent.paidAt),
      },
    });
  }
  return { month: rent.month, paidBefore: Number(rent.paidAmount), paidAfter: next.paid };
}

// Two people taking the same payment back at once: the second finds it gone.
function goneAlready(error: unknown) {
  const code = error instanceof Error && "code" in error ? error.code : null;
  if (code === "P2025" || code === "P2034") return "notFound" as const;
  throw error;
}

// Takes one mistaken payment to a market's owner back: the entry is deleted and the month shows as
// owed again. A month with no payment left loses its row too, so it owes what it did before the
// payment was written; a row that came from an import stays, as unpaid.
export async function reverseOwnerRentPayment(formData: FormData): Promise<PaymentReversalResult> {
  const user = await requireAdmin();
  const transactionId = str(formData, "transactionId");
  if (!transactionId) return { ok: false, error: "missingFields" };

  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.transaction.findUnique({
      where: { id: transactionId },
      select: { type: true, amount: true, date: true, method: true, propertyId: true, unitId: true, ownerRentPaymentId: true },
    });
    if (!payment) return "notFound" as const;
    if (payment.type !== "RENT_PAID_TO_OWNER" || !payment.ownerRentPaymentId) return "notReversible" as const;

    await tx.transaction.delete({ where: { id: transactionId } });
    const rent = await tx.ownerRentPayment.findUnique({
      where: { id: payment.ownerRentPaymentId },
      select: {
        id: true, month: true, dueAmount: true, paidAmount: true, importBatchId: true,
        transactions: { orderBy: { date: "desc" }, take: 1, select: { date: true } },
      },
    });
    if (!rent) return "notFound" as const;
    const next = reversedPaymentState(Number(rent.paidAmount), Number(payment.amount), Number(rent.dueAmount));
    if (next.state === "NONE" && rent.transactions.length === 0 && !rent.importBatchId) {
      await tx.ownerRentPayment.delete({ where: { id: rent.id } });
    } else {
      await tx.ownerRentPayment.update({
        where: { id: rent.id },
        data: {
          paidAmount: next.paid,
          status: next.state === "NONE" ? "UNPAID" : next.state,
          paidAt: next.state === "NONE" ? null : (rent.transactions[0]?.date ?? null),
        },
      });
    }
    return { payment, rentId: rent.id, month: rent.month, paidBefore: Number(rent.paidAmount), paidAfter: next.paid };
  }, { isolationLevel: "Serializable" }).catch(goneAlready);

  if (typeof result === "string") return { ok: false, error: result };
  await recordAudit(user, {
    action: "ownerRentPayment.reverse",
    entity: "OwnerRentPayment",
    entityId: result.rentId,
    propertyId: result.payment.propertyId,
    summary: `Owner rent ${result.month}: ৳${result.payment.amount} taken back (paid ৳${result.paidBefore} -> ৳${result.paidAfter})`,
    details: { transactionId, ...result },
  });
  await refresh(["/market-owner-rent", `/market-owner-rent/${result.payment.propertyId}`, "/transactions", `/properties/${result.payment.propertyId}`]);
  return { ok: true };
}

const RENT_PAGES = ["/rent", "/rent/arrears", "/rent/report", "/transactions", "/tenants"];

// Takes one mistaken rent payment back, also when it is one of several for the same month: only
// that entry is deleted, the month's other payments stay.
export async function reverseRentPayment(formData: FormData): Promise<PaymentReversalResult> {
  const user = await requireAdmin();
  const transactionId = str(formData, "transactionId");
  if (!transactionId) return { ok: false, error: "missingFields" };

  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.transaction.findUnique({
      where: { id: transactionId },
      select: { type: true, amount: true, date: true, method: true, propertyId: true, tenantLeaseId: true, rentPaymentId: true, paymentReceiptId: true },
    });
    if (!payment) return "notFound" as const;
    if (payment.type !== "RENT_RECEIVED_FROM_TENANT" || !payment.rentPaymentId) return "notReversible" as const;

    await tx.transaction.delete({ where: { id: transactionId } });
    const rent = await takeOffRentMonth(tx, payment.rentPaymentId, Number(payment.amount));
    if (!rent) return "notFound" as const;
    await removeFromReceiptCheck(tx, payment.paymentReceiptId, [
      { id: rent.month, utility: false, cents: Math.round(Number(payment.amount) * 100) },
    ]);
    return { payment, rent };
  }, { isolationLevel: "Serializable" }).catch(goneAlready);

  if (typeof result === "string") return { ok: false, error: result };
  const { payment, rent } = result;
  await recordAudit(user, {
    action: "rentPayment.reverse",
    entity: "RentPayment",
    entityId: payment.rentPaymentId,
    propertyId: payment.propertyId,
    summary: `Rent ${rent.month}: ৳${payment.amount} taken back (paid ৳${rent.paidBefore} -> ৳${rent.paidAfter})`,
    details: { transactionId, ...result },
  });
  await refresh([...RENT_PAGES, `/tenants/${payment.tenantLeaseId}`]);
  return { ok: true };
}

// Undoes rent that was taken out of a tenant's advance: the money goes back into the advance and
// the month shows as owed again. Not once the tenant has left, when the advance is settled.
export async function reverseAdvanceDeduction(formData: FormData): Promise<PaymentReversalResult> {
  const user = await requireAdmin();
  const adjustmentId = str(formData, "transactionId");
  if (!adjustmentId) return { ok: false, error: "missingFields" };

  const result = await prisma.$transaction(async (tx) => {
    const deduction = await tx.downpaymentAdjustment.findUnique({
      where: { id: adjustmentId },
      select: {
        amountAdjusted: true, reason: true, createdAt: true, rentPaymentId: true, tenantLeaseId: true,
        tenantLease: { select: { status: true, unit: { select: { unitType: { select: { propertyId: true } } } } } },
      },
    });
    if (!deduction) return "notFound" as const;
    if (deduction.tenantLease.status !== "ACTIVE") return "notReversible" as const;

    await tx.downpaymentAdjustment.delete({ where: { id: adjustmentId } });
    const rent = await takeOffRentMonth(tx, deduction.rentPaymentId, Number(deduction.amountAdjusted));
    if (!rent) return "notFound" as const;
    await tx.tenantLease.update({
      where: { id: deduction.tenantLeaseId },
      data: { currentDownpaymentBalance: { increment: deduction.amountAdjusted } },
    });
    return { deduction, rent };
  }, { isolationLevel: "Serializable" }).catch(goneAlready);

  if (typeof result === "string") return { ok: false, error: result };
  const { deduction, rent } = result;
  await recordAudit(user, {
    action: "advanceDeduction.reverse",
    entity: "RentPayment",
    entityId: deduction.rentPaymentId,
    propertyId: deduction.tenantLease.unit.unitType.propertyId,
    summary: `Rent ${rent.month}: ৳${deduction.amountAdjusted} put back into the advance (paid ৳${rent.paidBefore} -> ৳${rent.paidAfter})`,
    details: { adjustmentId, ...result },
  });
  await refresh([...RENT_PAGES, `/tenants/${deduction.tenantLeaseId}`]);
  return { ok: true };
}
