"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { requireCurrentUser } from "@/lib/auth/session";
import { readCombinedSelection } from "@/lib/combined-rent";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { localizedMutationPaths } from "@/lib/localized-revalidation";
import { paymentMonthDueDate } from "@/lib/payment-month";
import { prisma } from "@/lib/prisma";
import { validReceiptRequestId } from "@/lib/receipt-request";
import { addMonthsToMonthStr, collectableBalances } from "@/lib/rent-balances";
import { RENT_DUE_DAY } from "@/lib/rent-ledger";
import { readPaymentParts, splitByPart } from "@/lib/take-money";
import { tenantUtilityArrearsWhere } from "@/lib/tenant-utility-arrears";
import { isValidTransactionDate } from "@/lib/transaction-edit";

// Rent and utility bills of one tenant (one unit or several, also one they have left owing),
// received in one go: recorded unit by unit (one Transaction per rent month or bill, and per way the
// money came), all sharing one receipt number. All or nothing.
export async function recordCombinedRentPayment(formData: FormData) {
  const user = await requireCurrentUser();
  const invalid = { ok: false as const, reason: "invalid" as const };
  const changed = { ok: false as const, reason: "changed" as const };
  const text = (key: string) => {
    const value = formData.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  const date = text("date");
  const today = dhakaTodayISO();
  const selection = readCombinedSelection(text("selection"));
  const parts = selection && readPaymentParts(text("payments"), selection.reduce((sum, row) => sum + row.amountCents, 0));
  const requestId = text("receiptRequestId") || null;
  const anchorLeaseId = text("tenantLeaseId");
  if (!anchorLeaseId || !isValidTransactionDate(date) || date > today || !selection || !parts ||
      !validReceiptRequestId(requestId)) return invalid;

  const anchor = await prisma.tenantLease.findUnique({
    where: { id: anchorLeaseId },
    select: { tenantId: true, unit: { select: { unitType: { select: { propertyId: true } } } } },
  });
  if (!anchor) return changed;
  const { tenantId } = anchor;
  const { propertyId } = anchor.unit.unitType;
  const paidDate = new Date(date);
  const paymentReceiptId = requestId ?? randomUUID();
  // The form lists the oldest charge first; the money is shared out in that order.
  const pieces = splitByPart(selection, parts);
  const leaseIds = [...new Set(selection.map((row) => row.leaseId))];
  const replayed = () => prisma.transaction.findFirst({
    where: { paymentReceiptId, recordedByUserId: user.id, tenantLease: { tenantId } }, select: { id: true },
  });

  try {
    const saved = await prisma.$transaction(async (tx) => {
      // A retried submit of the same form must not take the money twice.
      if (requestId && await tx.transaction.findFirst({
        where: { paymentReceiptId, recordedByUserId: user.id, tenantLease: { tenantId } }, select: { id: true },
      })) return true;
      const leases = await tx.tenantLease.findMany({
        where: { id: { in: leaseIds }, tenantId, unit: { unitType: { propertyId, property: { deletedAt: null } } } },
        include: { rentRates: true, rentPayments: { select: { id: true, month: true, dueAmount: true, paidAmount: true } } },
      });
      if (leases.length !== leaseIds.length) return false;
      const current = today.slice(0, 7);
      const rent = selection.filter((row) => !row.billId);
      const billed = selection.filter((row) => row.billId);
      const bills = billed.length ? await tx.utilityBill.findMany({
        where: {
          propertyId,
          id: { in: billed.map((row) => row.billId!) },
          OR: leases.map((lease) => tenantUtilityArrearsWhere(lease, addMonthsToMonthStr(current, 1))),
        },
        select: { id: true, unitId: true, amount: true, paidAmount: true },
      }) : [];
      const billById = new Map(bills.map((bill) => [bill.id, bill]));
      const unitOf = new Map(leases.map((lease) => [lease.id, lease.unitId]));
      const balances = new Map(leases.flatMap((lease) =>
        collectableBalances(lease, current).map((balance) => [`${lease.id}|${balance.month}`, balance] as const)));
      const latest = addMonthsToMonthStr(current, 36);
      // Recheck every selected balance before writing any part of the payment.
      if (rent.some((row) => row.month > latest || balances.get(`${row.leaseId}|${row.month}`)?.remainingCents !== row.remainingCents) ||
          billed.some((row) => {
            const bill = billById.get(row.billId!);
            return !bill || bill.unitId !== unitOf.get(row.leaseId) ||
              Math.round(Number(bill.amount.minus(bill.paidAmount)) * 100) !== row.remainingCents;
          })) return false;
      for (const row of billed) {
        const { leaseId, billId, amountCents, remainingCents } = row;
        const bill = billById.get(billId!)!;
        const amount = amountCents / 100;
        const settled = amountCents === remainingCents;
        await tx.utilityBill.update({
          where: { id: bill.id },
          data: { paidAmount: settled ? bill.amount : bill.paidAmount.plus(amount), status: settled ? "PAID" : "PARTIAL" },
        });
        for (const part of pieces.get(row)!) await tx.transaction.create({
          data: {
            propertyId, unitId: bill.unitId, tenantLeaseId: leaseId, utilityBillId: bill.id,
            amount: part.amountCents / 100, method: part.method, notes: part.reference,
            type: "UTILITY_REIMBURSEMENT_FROM_TENANT", direction: "INCOMING", date: paidDate, recordedByUserId: user.id, paymentReceiptId,
          },
        });
      }
      for (const row of rent) {
        const { leaseId, month, amountCents } = row;
        const { payment, dueCents, remainingCents } = balances.get(`${leaseId}|${month}`)!;
        const amount = amountCents / 100;
        const status = amountCents === remainingCents ? "PAID" : "PARTIAL";
        const rentPayment = payment
          ? await tx.rentPayment.update({
              where: { id: payment.id },
              data: { paidAmount: { increment: amount }, paidAt: paidDate, status },
            })
          : await tx.rentPayment.create({
              data: {
                tenantLeaseId: leaseId, month, dueDate: paymentMonthDueDate(month, RENT_DUE_DAY),
                dueAmount: dueCents / 100, paidAmount: amount, paidAt: paidDate, status,
              },
            });
        for (const part of pieces.get(row)!) await tx.transaction.create({
          data: {
            propertyId, tenantLeaseId: leaseId, rentPaymentId: rentPayment.id,
            amount: part.amountCents / 100, method: part.method, notes: part.reference,
            type: "RENT_RECEIVED_FROM_TENANT", direction: "INCOMING", date: paidDate, recordedByUserId: user.id, paymentReceiptId,
          },
        });
      }
      return true;
    }, { isolationLevel: "Serializable", timeout: 30_000 });
    if (!saved) return changed;
  } catch (error) {
    if (error instanceof Error && "code" in error && (error.code === "P2034" || error.code === "P2002")) {
      if (!requestId || !(await replayed())) return changed;
    } else throw error;
  }

  const locale = await getLocale();
  const paths = ["/dashboard", "/rent", "/rent/arrears", "/rent/report", "/reports/market", "/transactions", "/tenants", "/utility-bills",
    `/properties/${propertyId}`, ...leaseIds.flatMap((id) => [`/tenants/${id}`, `/tenants/${id}/invoice`, `/tenants/${id}/history`])];
  for (const path of paths) for (const localized of localizedMutationPaths(locale, path)) revalidatePath(localized);
  const month = text("month");
  redirect({
    href: `/tenants/${leaseIds[0]}/receipts/${paymentReceiptId}?from=together${/^\d{4}-\d{2}$/.test(month) ? `&month=${month}` : ""}${text("embed") === "1" ? "&embed=1" : ""}`,
    locale,
  });
}
