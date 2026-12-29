"use server";

import { dhakaToday } from "@/lib/dhaka-time";
import { revalidatePath } from "next/cache";
import { getLocale, getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { redirect } from "@/i18n/navigation";

import { requireCurrentUser } from "@/lib/auth/session";
import { assertAmounts, moneyDate, parseMoneyAmount, isPastOrTodayDate } from "@/lib/money-input";
import { saveOnce } from "@/lib/save-once";
import { isPaymentMonth } from "@/lib/payment-month";
import { remainingAmount } from "@/lib/payment-progress";
import { readPaymentParts, REFERENCE_MAX } from "@/lib/take-money";
import { recordAudit } from "@/lib/audit";
import { OWNER_RENT_MONTHS_BEHIND } from "@/lib/market-owner-rent";
import { getMarketOwnerMonths } from "@/lib/market-owner-rent-data";
import { localizedMutationPaths } from "@/lib/localized-revalidation";
function str(formData: FormData, key: string) {
  const v = formData.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

// Records rent handed to a market's owner for one chosen month (`billingMonth`), whatever day the
// money was paid: the month decides which rent is settled, the date decides which month's cost it is.
// Either a whole-property sum (unitId omitted) or one shop's share; both count toward the month,
// and together they can never pass what the month comes to. Money handed over in more than one way
// at once (part cash, part bank) is one entry per way, all under the form's one request id.
// Finds-then-writes manually rather than relying on the (agreementId, month, unitId) unique
// constraint's upsert shortcut, because Postgres treats every NULL unitId as distinct — a DB-level
// upsert would never match an existing whole-property (null-unit) row and would just keep inserting
// duplicates instead of correcting the entry.
// `left` comes back, with nothing saved, when the month owes less than that by now.
export async function recordOwnerRentPayment(formData: FormData): Promise<{ left: number | null }> {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const propertyId = str(formData, "propertyId");
  const month = str(formData, "billingMonth");
  const dateStr = str(formData, "date");
  const amountRaw = parseMoneyAmount(str(formData, "amount"));
  const unitId = str(formData, "unitId");
  if (!propertyId || !isPaymentMonth(month)) throw new Error("Missing property or month");
  if (!amountRaw) throw new Error("Invalid owner rent amount");
  if (!dateStr || !isPastOrTodayDate(dateStr)) throw new Error("Invalid owner rent date");
  const amount = Number(amountRaw);
  const paidDate = new Date(dateStr);
  const parts = readPaymentParts(str(formData, "payments"), Math.round(amount * 100));
  if (!parts) throw new Error("Invalid owner rent payment methods");
  const carrier = str(formData, "carrier")?.slice(0, REFERENCE_MAX);
  const t = await getTranslations("Properties");
  const carrierNote = carrier ? t("ownerRentCarrierNote", { name: carrier }) : null;

  // Set inside the transaction below; the cast stops TypeScript from narrowing it to null.
  let left = null as number | null;
  // The same form sent twice (double click, retry) must not pay twice.
  await saveOnce(str(formData, "requestId"), user.id, async (tx, entry) => {
    left = null;
    // Only months the market's agreement covers, from the start of the accounts up to now.
    const owed = (await getMarketOwnerMonths(propertyId, tx)).find((m) => m.month === month);
    if (!owed) throw new Error("No owner rent for this market and month");
    if (amount > owed.left) {
      left = owed.left;
      return;
    }

    const unit = unitId
      ? await tx.unit.findFirst({
          where: { id: unitId, unitType: { propertyId } },
          select: { ownerRentAmount: true, unitType: { select: { ownerRentAmount: true } } },
        })
      : null;
    if (unitId && !unit) throw new Error("Unit does not belong to this property");

    const existing = await tx.ownerRentPayment.findFirst({
      where: { ownerLeaseAgreementId: owed.agreementId, month, unitId },
    });
    // `amount` is the money handed over this time; it adds to what the month already has.
    const paidAmount = Math.round((Number(existing?.paidAmount ?? 0) + amount) * 100) / 100;
    const dueAmount = unit
      ? Math.max(Number(existing?.dueAmount ?? unit.ownerRentAmount ?? unit.unitType.ownerRentAmount ?? 0), paidAmount)
      : owed.due;
    const settled = unit ? paidAmount >= dueAmount : remainingAmount(owed.left, amount) === 0;
    const data = { dueAmount, paidAmount, status: settled ? "PAID" : "PARTIAL", paidAt: paidDate } as const;

    const payment = existing
      ? await tx.ownerRentPayment.update({ where: { id: existing.id }, data })
      : await tx.ownerRentPayment.create({
          data: { ...data, ownerLeaseAgreementId: owed.agreementId, unitId, month, dueDate: new Date(`${month}-01`) },
        });

    for (const part of parts) {
      await tx.transaction.create({
        data: {
          ...entry,
          propertyId,
          type: "RENT_PAID_TO_OWNER",
          direction: "OUTGOING",
          amount: part.amountCents / 100,
          method: part.method,
          notes: [part.reference, carrierNote].filter(Boolean).join(" · ") || null,
          unitId,
          ownerRentPaymentId: payment.id,
          date: paidDate,
        },
      });
    }
  });

  // No redirect: the form is opened from more than one page and simply closes.
  for (const path of ["/market-owner-rent", `/market-owner-rent/${propertyId}`, `/properties/${propertyId}`, "/transactions"].flatMap((p) => localizedMutationPaths(locale, p))) {
    revalidatePath(path);
  }
  return { left };
}

// Sets whether a market's owner is paid the running month's rent or the month before's. It only
// decides which month the pages show as due; money already recorded stays where it is.
export async function setOwnerRentMonthsBehind(propertyId: string, monthsBehind: number) {
  const user = await requireCurrentUser();
  if (typeof propertyId !== "string" || !(OWNER_RENT_MONTHS_BEHIND as readonly number[]).includes(monthsBehind)) {
    throw new Error("Invalid owner rent month");
  }
  const market = await prisma.property.findFirst({
    where: { id: propertyId, deletedAt: null }, select: { name: true, ownerRentMonthsBehind: true },
  });
  if (!market) throw new Error("Market not found");
  if (market.ownerRentMonthsBehind !== monthsBehind) {
    await prisma.property.update({ where: { id: propertyId }, data: { ownerRentMonthsBehind: monthsBehind } });
    await recordAudit(user, {
      action: "property.ownerRentMonth", entity: "Property", entityId: propertyId, propertyId,
      summary: `${market.name}: owner rent months behind ${market.ownerRentMonthsBehind} -> ${monthsBehind}`,
    });
  }
  const locale = await getLocale();
  for (const path of ["/market-owner-rent", `/market-owner-rent/${propertyId}`, `/properties/${propertyId}`, "/owner-report"].flatMap((p) => localizedMutationPaths(locale, p))) {
    revalidatePath(path);
  }
}

// Ending the agreement also settles the downpayment the company originally
// gave the owner — same "refund" concept as vacateTenantLease, mirrored in
// the opposite direction: the owner (not the company) is the one returning
// money. A partial refund is legitimate (owner may deduct damages/dues), so
// the amount is editable rather than always assumed to be the full deposit.
export async function endLeaseAgreement(formData: FormData) {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const agreementId = formData.get("agreementId") as string;
  const propertyId = formData.get("propertyId") as string;
  if (!agreementId || !propertyId) throw new Error("Missing agreement or property id");

  const refundAmountRaw = str(formData, "refundAmount");
  const methodRaw = formData.get("refundMethod");
  const method =
    methodRaw === "CASH" ||
    methodRaw === "BKASH" ||
    methodRaw === "NAGAD" ||
    methodRaw === "BANK" ||
    methodRaw === "OTHER"
      ? methodRaw
      : null;

  await prisma.$transaction(async (tx) => {
    const agreement = await tx.ownerLeaseAgreement.findFirst({
      where: { id: agreementId, propertyId, status: "ACTIVE" },
      select: { downpaymentAmount: true },
    });
    if (!agreement) return;

    await tx.ownerLeaseAgreement.updateMany({
      where: { id: agreementId, propertyId, status: "ACTIVE" },
      data: { status: "ENDED", endDate: dhakaToday() },
    });

    const maxRefund = Number(agreement.downpaymentAmount ?? 0);
    const requested = refundAmountRaw ? Number(refundAmountRaw) : 0;
    const refundAmount = Math.min(Math.max(0, requested), maxRefund);
    // Not counted as income — this is the company getting its own deposit
    // back, not revenue. Recorded for ledger/history purposes only.
    if (refundAmount > 0) {
      await tx.transaction.create({
        data: {
          recordedByUserId: user.id,
          propertyId,
          type: "DOWNPAYMENT_REFUND_FROM_OWNER",
          direction: "INCOMING",
          amount: refundAmount,
          method,
          date: dhakaToday(),
        },
      });
    }
  });

  revalidatePath(`/properties/${propertyId}`);
  redirect({ href: `/properties/${propertyId}`, locale });
}

// Ends the current active agreement (if there is one) and starts a new one,
// atomically — the "renew with new terms" flow. oldAgreementId is optional
// since a property could in principle have no active agreement to end.
export async function renewLeaseAgreement(formData: FormData) {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const propertyId = formData.get("propertyId") as string;
  if (!propertyId) throw new Error("Missing property id");

  const oldAgreementId = str(formData, "oldAgreementId");
  const rentMode = formData.get("rentMode");
  const fixedMonthlyRentAmount = rentMode === "fixed" ? str(formData, "fixedMonthlyRentAmount") : null;
  // Same fixed-vs-per-unit duality as the rent: in per-unit mode the total
  // downpayment is derived from summing each unit's own ownerDownpaymentAmount
  // (edited via EditUnitTypeDialog, unaffected by starting a new agreement),
  // not entered as one lump figure here.
  const downpaymentAmount = rentMode === "fixed" ? str(formData, "downpaymentAmount") : null;
  const downpaymentMethodRaw = formData.get("downpaymentMethod");
  const downpaymentMethod =
    downpaymentMethodRaw === "CASH" ||
    downpaymentMethodRaw === "BKASH" ||
    downpaymentMethodRaw === "NAGAD" ||
    downpaymentMethodRaw === "BANK" ||
    downpaymentMethodRaw === "OTHER"
      ? downpaymentMethodRaw
      : null;
  const startDate = str(formData, "startDate");
  const endDate = str(formData, "endDate");
  const notes = str(formData, "notes");
  if (!startDate) throw new Error("Missing required agreement fields");
  assertAmounts(fixedMonthlyRentAmount, downpaymentAmount);
  // Both rent and advance are optional for the fixed mode — the owner may
  // not have settled on a figure (or received an advance) yet when the
  // agreement is renewed.

  await prisma.$transaction(async (tx) => {
    // One market, one running agreement: a second press or a page left open must not start another.
    const running = await tx.ownerLeaseAgreement.findFirst({
      where: { propertyId, status: "ACTIVE" },
      select: { id: true, downpaymentAmount: true },
    });
    if ((running?.id ?? null) !== oldAgreementId) throw new Error("The running agreement has changed");
    if (running) {
      const ended = await tx.ownerLeaseAgreement.updateMany({
        where: { id: running.id, status: "ACTIVE" },
        data: { status: "ENDED", endDate: new Date(startDate) },
      });
      if (ended.count !== 1) throw new Error("The running agreement has changed");
    }
    // The advance the owner already holds stays with them under the new agreement, so it can still
    // be taken back when that one ends. Only `downpaymentAmount`, money given now, is an entry.
    const held = Math.round((Number(running?.downpaymentAmount ?? 0) + Number(downpaymentAmount ?? 0)) * 100) / 100;
    await tx.ownerLeaseAgreement.create({
      data: {
        propertyId,
        downpaymentAmount: held > 0 ? held : null,
        fixedMonthlyRentAmount,
        startDate: new Date(startDate),
        endDate: endDate ? new Date(endDate) : undefined,
        notes,
        status: "ACTIVE",
      },
    });

    // New agreement, new deposit — not an operating expense, same reasoning
    // as createProperty's own DOWNPAYMENT_PAID_TO_OWNER entry.
    if (Number(downpaymentAmount ?? 0) > 0) {
      await tx.transaction.create({
        data: {
          recordedByUserId: user.id,
          propertyId,
          type: "DOWNPAYMENT_PAID_TO_OWNER",
          direction: "OUTGOING",
          amount: downpaymentAmount!,
          method: downpaymentMethod,
          date: moneyDate(startDate),
        },
      });
    }
  });

  revalidatePath(`/properties/${propertyId}`);
  redirect({ href: `/properties/${propertyId}`, locale });
}
