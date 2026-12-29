"use server";

import type { Prisma } from "@/generated/prisma/client";
import { dhakaISO, dhakaToday, dhakaTodayISO } from "@/lib/dhaka-time";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { redirect } from "@/i18n/navigation";

import { requireCurrentUser } from "@/lib/auth/session";
import { findClash, stayDays, type RoomStay } from "@/lib/room-booking";
import { assertAmounts, parseMoneyAmount, isPastOrTodayDate } from "@/lib/money-input";
import { remainingAmount } from "@/lib/payment-progress";
import { saveOnce } from "@/lib/save-once";
import { readPaymentParts } from "@/lib/take-money";

function str(formData: FormData, key: string) {
  const v = formData.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

function parseMethod(formData: FormData, key: string) {
  const raw = formData.get(key);
  return raw === "CASH" || raw === "BKASH" || raw === "NAGAD" || raw === "BANK" || raw === "BANK_CHECK" || raw === "OTHER" ? raw : null;
}

// The first booking that already has this room on any of these nights, `except` the one being changed.
async function roomClash(tx: Prisma.TransactionClient, unitId: string, from: string, to: string | null, except?: string) {
  const stays = await tx.guestStay.findMany({
    where: { unitId, id: { not: except }, status: { in: ["RESERVED", "CHECKED_IN"] } },
    orderBy: { checkInDate: "asc" },
    select: { unitId: true, guestName: true, checkInDate: true, checkOutDate: true, status: true },
  });
  const days: RoomStay[] = stays.map(stayDays);
  return findClash(days, unitId, from, to, dhakaTodayISO());
}

// New bookings always start RESERVED — check-in is its own explicit action
// (front desk marks it when the guest actually walks in), never inferred
// just because the check-in date has arrived.
export async function createGuestStay(formData: FormData): Promise<{ clash: RoomStay }> {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const propertyId = formData.get("propertyId") as string;
  const unitId = formData.get("unitId") as string;
  if (!propertyId || !unitId) throw new Error("Missing property or unit id");

  const guestName = str(formData, "guestName");
  const checkInDate = str(formData, "checkInDate");
  const ratePerNight = str(formData, "ratePerNight");
  const totalAmount = str(formData, "totalAmount");
  if (!guestName || !checkInDate || !ratePerNight || !totalAmount) {
    throw new Error("Missing required booking fields");
  }

  const guestIdTypeRaw = formData.get("guestIdType");
  const guestIdType =
    guestIdTypeRaw === "NID" || guestIdTypeRaw === "PASSPORT" || guestIdTypeRaw === "OTHER" ? guestIdTypeRaw : null;
  const numberOfGuestsRaw = str(formData, "numberOfGuests");
  const checkOutDate = str(formData, "checkOutDate");
  const depositAmount = str(formData, "depositAmount");
  const idDocumentUrl = str(formData, "idDocumentUrl");
  const idDocumentFileType = str(formData, "idDocumentFileType");
  assertAmounts(ratePerNight, totalAmount, depositAmount);
  if (checkOutDate && checkOutDate < checkInDate) throw new Error("Check-out is before check-in");
  // A guest goes only into an open room with no tenant in it.
  const room = await prisma.unit.findFirst({
    where: { id: unitId, unitType: { propertyId } },
    select: { status: true, tenantLeases: { where: { status: "ACTIVE" }, select: { id: true }, take: 1 } },
  });
  if (!room) throw new Error("Unit does not belong to this property");
  if (room.status !== "ACTIVE" || room.tenantLeases.length) throw new Error("This room is not free for a guest");

  const clash = await prisma.$transaction(async (tx) => {
    // Two bookings saved at the same moment cannot both get the room.
    const taken = await roomClash(tx, unitId, checkInDate, checkOutDate);
    if (taken) return taken;
    const stay = await tx.guestStay.create({
      data: {
        unitId,
        guestName,
        guestPhone: str(formData, "guestPhone"),
        guestAddress: str(formData, "guestAddress"),
        guestIdType,
        guestIdNumber: str(formData, "guestIdNumber"),
        numberOfGuests: numberOfGuestsRaw ? Number(numberOfGuestsRaw) : 1,
        checkInDate: new Date(checkInDate),
        checkOutDate: checkOutDate ? new Date(checkOutDate) : undefined,
        ratePerNight,
        totalAmount,
        depositAmount,
        notes: str(formData, "notes"),
      },
    });

    // The guest's deposit is money held, not income; written down so its refund has a matching entry.
    if (Number(depositAmount ?? 0) > 0) {
      await tx.transaction.create({
        data: {
          recordedByUserId: user.id,
          propertyId,
          type: "GUEST_DEPOSIT_RECEIVED",
          direction: "INCOMING",
          amount: depositAmount!,
          method: parseMethod(formData, "depositMethod"),
          guestStayId: stay.id,
          date: dhakaToday(),
        },
      });
    }

    if (idDocumentUrl) {
      await tx.document.create({
        data: {
          ownerType: "GUEST_STAY",
          guestStayId: stay.id,
          fileUrl: idDocumentUrl,
          fileType: idDocumentFileType,
        },
      });
    }
    return null;
  }, { isolationLevel: "Serializable" });
  if (clash) return { clash };

  const returnTo = str(formData, "returnTo") ?? "/guest-stays";
  revalidatePath(returnTo);
  return redirect({ href: returnTo, locale });
}

// The guest stays longer, leaves sooner or comes on another day: the days change and the total with
// them. The room must be free on the new days, and the total never goes below the money already
// taken. Nothing is said back when it was saved.
export async function changeGuestStay(formData: FormData): Promise<{ clash: RoomStay } | { paid: number } | { closed: true }> {
  await requireCurrentUser();
  const locale = await getLocale();
  const guestStayId = str(formData, "guestStayId");
  const propertyId = str(formData, "propertyId");
  const checkOutDate = str(formData, "checkOutDate");
  const totalAmount = str(formData, "totalAmount");
  if (!guestStayId || !propertyId || !checkOutDate || !totalAmount) throw new Error("Missing booking fields");
  assertAmounts(totalAmount);

  const refused = await prisma.$transaction(async (tx) => {
    const stay = await tx.guestStay.findFirst({
      where: { id: guestStayId, status: { in: ["RESERVED", "CHECKED_IN"] }, unit: { unitType: { propertyId } } },
      select: {
        unitId: true, status: true, checkInDate: true,
        transactions: { where: { type: "GUEST_STAY_PAYMENT_RECEIVED" }, select: { amount: true } },
      },
    });
    // Cancelled or checked out on another screen meanwhile.
    if (!stay) return { closed: true as const };
    // Someone already in the room came on the day that is written.
    const cameOn = dhakaISO(stay.checkInDate);
    const checkInDate = stay.status === "RESERVED" ? str(formData, "checkInDate") ?? cameOn : cameOn;
    if (checkOutDate < checkInDate) throw new Error("Check-out is before check-in");
    const taken = await roomClash(tx, stay.unitId, checkInDate, checkOutDate, guestStayId);
    if (taken) return { clash: taken };
    const paid = stay.transactions.reduce((sum, row) => sum + Math.round(Number(row.amount) * 100), 0) / 100;
    if (Number(totalAmount) < paid) return { paid };
    await tx.guestStay.update({
      where: { id: guestStayId },
      data: { checkInDate: new Date(checkInDate), checkOutDate: new Date(checkOutDate), totalAmount },
    });
    return null;
  }, { isolationLevel: "Serializable" });
  if (refused) return refused;

  const returnTo = str(formData, "returnTo") ?? `/properties/${propertyId}`;
  revalidatePath(returnTo);
  return redirect({ href: returnTo, locale });
}

// Check-in, cancel and no-show. The last two also give back what they choose of the deposit held, as
// check-out does, so a cancelled booking does not keep the guest's money unnoticed.
export async function updateGuestStayStatus(formData: FormData): Promise<{ guest: string }> {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const guestStayId = formData.get("guestStayId") as string;
  const status = formData.get("status") as string;
  if (!guestStayId || !status) throw new Error("Missing booking id or status");
  if (!["CHECKED_IN", "CANCELLED", "NO_SHOW"].includes(status)) {
    throw new Error("Invalid status transition");
  }

  if (status === "CHECKED_IN") {
    const stay = await prisma.guestStay.findUnique({ where: { id: guestStayId }, select: { unitId: true } });
    const inRoom = stay ? await prisma.guestStay.findFirst({
      where: { unitId: stay.unitId, status: "CHECKED_IN", id: { not: guestStayId } }, select: { guestName: true },
    }) : null;
    if (inRoom) return { guest: inRoom.guestName };
  }

  // Only a booking still waiting changes here; one already cancelled or checked in stays as it is.
  const refund = status === "CHECKED_IN" ? 0 : Number(str(formData, "refundAmount") ?? 0);
  if (!Number.isFinite(refund) || refund < 0) throw new Error("Invalid deposit refund");
  await prisma.$transaction(async (tx) => {
    const changed = await tx.guestStay.updateMany({
      where: { id: guestStayId, status: "RESERVED" },
      data: { status: status as "CHECKED_IN" | "CANCELLED" | "NO_SHOW" },
    });
    // Pressed twice, or on two screens: the deposit is given back once.
    if (changed.count === 0 || refund === 0) return;
    const stay = await tx.guestStay.findUniqueOrThrow({
      where: { id: guestStayId },
      select: { depositAmount: true, unit: { select: { unitType: { select: { propertyId: true } } } } },
    });
    if (refund > Number(stay.depositAmount ?? 0)) throw new Error("Refund is more than the deposit");
    await tx.transaction.create({
      data: {
        recordedByUserId: user.id,
        propertyId: stay.unit.unitType.propertyId,
        type: "GUEST_DEPOSIT_REFUND",
        direction: "OUTGOING",
        amount: refund,
        method: parseMethod(formData, "refundMethod"),
        guestStayId,
        date: dhakaToday(),
      },
    });
  });

  const returnTo = str(formData, "returnTo") ?? "/guest-stays";
  revalidatePath(returnTo);
  return redirect({ href: returnTo, locale });
}

// Checking out also settles any incidental/damage deposit still held — same
// refund shape as vacateTenantLease/endLeaseAgreement: a real Transaction
// (GUEST_DEPOSIT_REFUND, OUTGOING) that's excluded from netProfit, since
// returning the guest's own deposit isn't a company cost. Partial refund is
// legitimate (damage deduction), so the amount is editable.
export async function checkOutGuestStay(formData: FormData) {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const guestStayId = formData.get("guestStayId") as string;
  const propertyId = formData.get("propertyId") as string;
  if (!guestStayId || !propertyId) throw new Error("Missing booking or property id");

  const refundAmountRaw = str(formData, "refundAmount");
  const method = parseMethod(formData, "refundMethod");

  await prisma.$transaction(async (tx) => {
    const stay = await tx.guestStay.findFirst({
      where: { id: guestStayId, status: "CHECKED_IN", unit: { unitType: { propertyId } } },
      select: { depositAmount: true },
    });
    if (!stay) return;

    await tx.guestStay.updateMany({
      where: { id: guestStayId, status: "CHECKED_IN" },
      data: { status: "CHECKED_OUT", checkOutDate: dhakaToday() },
    });

    const maxRefund = Number(stay.depositAmount ?? 0);
    const requested = refundAmountRaw ? Number(refundAmountRaw) : 0;
    const refundAmount = Math.min(Math.max(0, requested), maxRefund);
    if (refundAmount > 0) {
      await tx.transaction.create({
        data: {
          recordedByUserId: user.id,
          propertyId,
          type: "GUEST_DEPOSIT_REFUND",
          direction: "OUTGOING",
          amount: refundAmount,
          method,
          guestStayId,
          date: dhakaToday(),
        },
      });
    }
  });

  const returnTo = str(formData, "returnTo") ?? "/guest-stays";
  revalidatePath(returnTo);
  redirect({ href: returnTo, locale });
}

// Records money actually received for the stay — separate, repeatable action
// (booking → collect now or later, same "add then pay" shape as utility
// bills), rather than bundled into createGuestStay. Never more than the booking still owes: `left`
// comes back when someone else took money meanwhile.
export async function recordGuestStayPayment(formData: FormData): Promise<{ left: number }> {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const guestStayId = formData.get("guestStayId") as string;
  const propertyId = formData.get("propertyId") as string;
  if (!guestStayId || !propertyId) throw new Error("Missing booking or property id");

  const amountRaw = str(formData, "amount");
  if (!amountRaw) throw new Error("Missing amount");
  const amount = parseMoneyAmount(amountRaw);
  if (!amount) throw new Error("Invalid guest payment amount");
  const parts = readPaymentParts(str(formData, "payments"), Math.round(Number(amount) * 100));
  if (!parts) throw new Error("Invalid guest payment methods");
  const dateStr = str(formData, "date");
  if (dateStr && !isPastOrTodayDate(dateStr)) throw new Error("Invalid guest payment date");

  // Set inside the transaction below; the cast stops TypeScript from narrowing it to null.
  let left = null as number | null;
  await saveOnce(str(formData, "requestId"), user.id, async (tx, entry) => {
    left = null;
    const stay = await tx.guestStay.findFirst({
      where: { id: guestStayId, unit: { unitType: { propertyId } } },
      select: { totalAmount: true, transactions: { where: { type: "GUEST_STAY_PAYMENT_RECEIVED" }, select: { amount: true } } },
    });
    if (!stay) throw new Error("Booking does not belong to this property");
    const owed = remainingAmount(Number(stay.totalAmount), stay.transactions.reduce((sum, row) => sum + Number(row.amount), 0));
    if (Number(amount) > owed) {
      left = owed;
      return;
    }
    for (const part of parts) await tx.transaction.create({
      data: {
        ...entry,
        propertyId,
        type: "GUEST_STAY_PAYMENT_RECEIVED",
        direction: "INCOMING",
        amount: part.amountCents / 100,
        method: part.method,
        notes: part.reference,
        guestStayId,
        date: dateStr ? new Date(dateStr) : dhakaToday(),
      },
    });
  });
  if (left != null) return { left };

  const returnTo = str(formData, "returnTo") ?? "/guest-stays";
  revalidatePath(returnTo);
  return redirect({ href: returnTo, locale });
}
