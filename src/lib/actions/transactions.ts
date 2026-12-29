"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { isPastOrTodayDate } from "@/lib/money-input";
import { localizedMutationPaths } from "@/lib/localized-revalidation";
import {
  isDeletableByHand,
  isDirectlyEditableTransactionType,
} from "@/lib/transaction-edit";

import { readExpenseCategory } from "@/lib/expense-category";
import { requireCurrentUser, requireAdmin } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit";
// What the form posts as the place of an expense that belongs to no market.
const OFFICE = "COMPANY";
const PAYMENT_METHODS = ["CASH", "BKASH", "NAGAD", "BANK", "BANK_CHECK", "OTHER"] as const;

export type TransactionEditErrorCode =
  | "missingFields"
  | "invalidAmount"
  | "invalidDate"
  | "notFound"
  | "notEditable"
  | "voucherAmount";

export type TransactionEditResult =
  | { ok: true }
  | { ok: false; error: TransactionEditErrorCode };

export type TransactionDeleteErrorCode = "missingFields" | "notFound" | "notEditable";

export type TransactionDeleteResult =
  | { ok: true }
  | { ok: false; error: TransactionDeleteErrorCode };

function str(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

export async function updateManualTransaction(
  formData: FormData
): Promise<TransactionEditResult> {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const transactionId = str(formData, "transactionId");
  const amountRaw = str(formData, "amount");
  const dateRaw = str(formData, "date");
  const notes = str(formData, "notes");

  if (!transactionId || !amountRaw || !dateRaw || !notes) {
    return { ok: false, error: "missingFields" };
  }

  const amount = Number(amountRaw);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: "invalidAmount" };
  }
  if (!isPastOrTodayDate(dateRaw)) {
    return { ok: false, error: "invalidDate" };
  }

  const existing = await prisma.transaction.findUnique({
    where: { id: transactionId },
    select: {
      type: true,
      expenseCategory: true,
      direction: true,
      amount: true,
      date: true,
      notes: true,
      method: true,
      propertyId: true,
      unitId: true,
      rentPaymentId: true,
      payrollRecordId: true,
      utilityBillId: true,
      ownerRentPaymentId: true,
      tenantLeaseId: true,
      guestStayId: true,
      expenseVoucher: { select: { id: true, items: { select: { id: true, description: true, quantity: true, unitPrice: true } } } },
    },
  });
  if (!existing) return { ok: false, error: "notFound" };

  const hasSourceRecord = Boolean(
    existing.rentPaymentId ||
      existing.payrollRecordId ||
      existing.utilityBillId ||
      existing.ownerRentPaymentId ||
      existing.tenantLeaseId ||
      existing.guestStayId
  );
  if (!isDirectlyEditableTransactionType(existing.type) || hasSourceRecord) {
    return { ok: false, error: "notEditable" };
  }

  const methodRaw = str(formData, "method");
  const method = PAYMENT_METHODS.find((candidate) => candidate === methodRaw) ?? null;

  // What kind of expense it was. Nothing chosen leaves an older entry as it is.
  const categoryRaw = str(formData, "expenseCategory");
  const kind = categoryRaw ? readExpenseCategory(categoryRaw, str(formData, "ownCategory")) : null;
  if (categoryRaw && !kind) return { ok: false, error: "missingFields" };

  // The market it belongs to, or none (office). Moved to another place, it leaves its shop behind.
  const place = formData.has("place") ? str(formData, "place") : existing.propertyId ?? OFFICE;
  const propertyId = place === OFFICE ? null : place;
  if (!place || (propertyId && propertyId !== existing.propertyId &&
      !await prisma.property.findFirst({ where: { id: propertyId, deletedAt: null }, select: { id: true } }))) {
    return { ok: false, error: "missingFields" };
  }
  const change = {
    amount: amountRaw, date: new Date(dateRaw), method, notes, propertyId,
    unitId: propertyId === existing.propertyId ? existing.unitId : null,
    ...(kind ? { type: kind.type, expenseCategory: kind.category } : {}),
  };

  // The expense's bill must still add up. A one-line bill follows the new amount and note;
  // a bill of several lines cannot be split by guessing, so its amount stays as the lines say.
  const voucher = existing.expenseVoucher;
  const amountChanged = Math.round(amount * 100) !== Math.round(Number(existing.amount) * 100);
  if (voucher && voucher.items.length > 1 && amountChanged) {
    return { ok: false, error: "voucherAmount" };
  }
  const singleLine = voucher?.items.length === 1 ? voucher.items[0] : null;

  await prisma.$transaction(async (tx) => {
    await tx.transaction.update({
      where: { id: transactionId },
      data: change,
    });
    if (singleLine && (amountChanged || singleLine.description === existing.notes)) {
      await tx.expenseVoucherItem.update({
        where: { id: singleLine.id },
        data: {
          ...(amountChanged ? { quantity: 1, unitPrice: amountRaw } : {}),
          ...(singleLine.description === existing.notes ? { description: notes.slice(0, 200) } : {}),
        },
      });
    }
  });
  await recordAudit(user, {
    action: "transaction.update",
    entity: "Transaction",
    entityId: transactionId,
    propertyId: existing.propertyId,
    summary: `${existing.type}: ৳${existing.amount} -> ৳${amountRaw}`,
    details: { before: { ...existing, expenseVoucher: undefined }, after: { ...change, date: dateRaw } },
  });

  for (const path of localizedMutationPaths(locale, "/transactions")) {
    revalidatePath(path);
  }
  for (const id of new Set([existing.propertyId, propertyId])) if (id) revalidatePath(`/${locale}/properties/${id}`);

  return { ok: true };
}

export async function deleteManualTransaction(
  formData: FormData
): Promise<TransactionDeleteResult> {
  const user = await requireAdmin();
  const locale = await getLocale();
  const transactionId = str(formData, "transactionId");
  if (!transactionId) return { ok: false, error: "missingFields" };

  const existing = await prisma.transaction.findUnique({
    where: { id: transactionId },
    select: {
      type: true,
      direction: true,
      amount: true,
      date: true,
      notes: true,
      method: true,
      expenseCategory: true,
      billMonth: true,
      propertyId: true,
      rentPaymentId: true,
      payrollRecordId: true,
      utilityBillId: true,
      ownerRentPaymentId: true,
      tenantLeaseId: true,
      guestStayId: true,
    },
  });
  if (!existing) return { ok: false, error: "notFound" };

  const hasSourceRecord = Boolean(
    existing.rentPaymentId ||
      existing.payrollRecordId ||
      existing.utilityBillId ||
      existing.ownerRentPaymentId ||
      existing.tenantLeaseId ||
      existing.guestStayId
  );
  if (!isDeletableByHand(existing.type) || hasSourceRecord) {
    return { ok: false, error: "notEditable" };
  }

  await prisma.transaction.delete({ where: { id: transactionId } });
  await recordAudit(user, {
    action: "transaction.delete",
    entity: "Transaction",
    entityId: transactionId,
    propertyId: existing.propertyId,
    summary: `${existing.type}: ৳${existing.amount} (${existing.date.toISOString().slice(0, 10)})`,
    details: existing,
  });

  for (const path of [...localizedMutationPaths(locale, "/transactions"), `/${locale}/utility-bills/office`]) {
    revalidatePath(path);
  }
  if (existing.propertyId) {
    revalidatePath(`/${locale}/properties/${existing.propertyId}`);
  }

  return { ok: true };
}

