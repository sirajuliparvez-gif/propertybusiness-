"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireCurrentUser } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit";
import { localizedMutationPaths } from "@/lib/localized-revalidation";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { isPastOrTodayDate, parseMoneyAmount } from "@/lib/money-input";
import { latestCount, placeFlow } from "@/lib/money-places-data";
import { balanceOf, dayStart, isMoneyPlace, MONEY_PLACES, parseCount, type MoneyPlace } from "@/lib/money-places";

export type MoneyPlaceResult = { ok: true } | { ok: false; error: "nothingCounted" | "badAmount" | "badDate" | "samePlace" | "notFound" };

const text = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
};

async function refresh() {
  const locale = await getLocale();
  for (const path of ["/money", "/transactions"].flatMap((p) => localizedMutationPaths(locale, p))) revalidatePath(path);
}

// What someone found when counting. From here on that place's balance starts at this amount.
// Anyone signed in may count, a manager too: a count cannot be changed or deleted, and the page
// lists who counted and how far off the app it was, so a new count never hides missing money.
export async function saveMoneyCount(formData: FormData): Promise<MoneyPlaceResult> {
  const user = await requireCurrentUser();
  const counted: { place: MoneyPlace; amount: number }[] = [];
  for (const place of MONEY_PLACES) {
    const amount = parseCount(text(formData, place));
    if (amount === "invalid") return { ok: false, error: "badAmount" };
    if (amount != null) counted.push({ place, amount });
  }
  if (!counted.length) return { ok: false, error: "nothingCounted" };

  const startsAt = dayStart(dhakaTodayISO());
  const saved = await prisma.$transaction(async (tx) => {
    const rows = [];
    for (const { place, amount } of counted) {
      const before = await latestCount(tx, place);
      const expected = before ? balanceOf(Number(before.countedAmount), await placeFlow(tx, place, before)) : null;
      const row = await tx.moneyCount.create({
        data: { place, startsAt, countedAmount: amount, expectedAmount: expected, recordedByUserId: user.id },
      });
      rows.push({ id: row.id, place, counted: amount, expected });
    }
    return rows;
  }, { isolationLevel: "Serializable" });

  for (const row of saved) await recordAudit(user, {
    action: "moneyCount.create", entity: "MoneyCount", entityId: row.id,
    summary: `${row.place} counted ৳${row.counted}${row.expected == null ? "" : ` (app said ৳${row.expected})`}`, details: row,
  });
  await refresh();
  return { ok: true };
}

// The company's own money moved between places: neither income nor expense.
export async function recordMoneyTransfer(formData: FormData): Promise<MoneyPlaceResult> {
  const user = await requireCurrentUser();
  const [from, to, date] = [text(formData, "from"), text(formData, "to"), text(formData, "date")];
  const amount = parseMoneyAmount(text(formData, "amount"));
  if (!isMoneyPlace(from) || !isMoneyPlace(to) || from === to) return { ok: false, error: "samePlace" };
  if (!amount) return { ok: false, error: "badAmount" };
  if (!date || !isPastOrTodayDate(date)) return { ok: false, error: "badDate" };

  // The form's own id, so a double press or a retry records the money once.
  const requestId = text(formData, "requestId");
  if (!requestId || !/^[0-9a-f-]{36}$/i.test(requestId)) return { ok: false, error: "notFound" };
  if (await prisma.moneyTransfer.findUnique({ where: { id: requestId }, select: { id: true } })) return { ok: true };
  const move = await prisma.moneyTransfer.create({
    data: {
      id: requestId, fromPlace: from, toPlace: to, amount, date: new Date(date),
      notes: text(formData, "notes")?.slice(0, 200) ?? null, recordedByUserId: user.id,
    },
  });
  await recordAudit(user, {
    action: "moneyTransfer.create", entity: "MoneyTransfer", entityId: move.id, summary: `৳${amount} ${from} -> ${to}`, details: move,
  });
  await refresh();
  return { ok: true };
}

export async function deleteMoneyTransfer(formData: FormData): Promise<MoneyPlaceResult> {
  const user = await requireAdmin();
  const id = text(formData, "id");
  const move = id && await prisma.moneyTransfer.findUnique({ where: { id } });
  if (!move) return { ok: false, error: "notFound" };
  await prisma.moneyTransfer.deleteMany({ where: { id: move.id } });
  await recordAudit(user, {
    action: "moneyTransfer.delete", entity: "MoneyTransfer", entityId: move.id,
    summary: `৳${move.amount} ${move.fromPlace} -> ${move.toPlace} removed`, details: move,
  });
  await refresh();
  return { ok: true };
}

// Says how the money of an older entry moved, only where the entry does not say so yet.
export async function setEntryPlace(formData: FormData): Promise<MoneyPlaceResult> {
  const user = await requireAdmin();
  const [id, place] = [text(formData, "id"), text(formData, "place")];
  if (!id || !isMoneyPlace(place)) return { ok: false, error: "notFound" };
  const { count } = await prisma.transaction.updateMany({
    where: { id, OR: [{ method: null }, { method: "OTHER" }] }, data: { method: place },
  });
  if (!count) return { ok: false, error: "notFound" };
  await recordAudit(user, {
    action: "transaction.update", entity: "Transaction", entityId: id, summary: `Payment method set to ${place}`, details: { method: place },
  });
  await refresh();
  return { ok: true };
}
