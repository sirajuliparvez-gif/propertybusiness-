"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { redirect } from "@/i18n/navigation";

import { requireCurrentUser } from "@/lib/auth/session";
import { parseMoneyAmount, isPastOrTodayDate } from "@/lib/money-input";
function str(formData: FormData, key: string) {
  const v = formData.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

// propertyId is null for a company-wide/office expense (rent isn't tied to
// any single property's P&L) — same nullable convention as company-staff
// Employee.propertyId. Reports already fold a null-propertyId
// MAINTENANCE_EXPENSE/OTHER transaction into the synthetic company row
// (reports-data.ts's COMPANY_KEY), so no reporting changes were needed.
export async function addExpense(formData: FormData) {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const propertyId = str(formData, "propertyId");

  const type = formData.get("type") === "OTHER" ? "OTHER" : "MAINTENANCE_EXPENSE";
  const amount = str(formData, "amount");
  const date = str(formData, "date");
  const notes = str(formData, "notes");
  const unitId = propertyId ? str(formData, "unitId") : null;
  const methodRaw = formData.get("method");
  const method =
    methodRaw === "CASH" ||
    methodRaw === "BKASH" ||
    methodRaw === "NAGAD" ||
    methodRaw === "BANK" ||
    methodRaw === "OTHER"
      ? methodRaw
      : null;

  // notes is required here (enforced client-side too) — with only two broad
  // categories (repair/other), it's the one place a specific reason for the
  // expense actually gets recorded, so an expense with no reason at all
  // isn't useful to anyone reviewing the ledger later.
  if (!amount || !date || !notes) throw new Error("Missing required expense fields");
  // Zero, negative, non-numeric or absurdly large amounts and future dates are refused here, not only in the form.
  const validAmount = parseMoneyAmount(amount);
  if (!validAmount) throw new Error("Invalid expense amount");
  if (!isPastOrTodayDate(date)) throw new Error("Invalid expense date");

  if (unitId && !await prisma.unit.findFirst({ where: { id: unitId, unitType: { propertyId: propertyId! } }, select: { id: true } })) {
    throw new Error("Unit does not belong to this property");
  }

  await prisma.transaction.create({
    data: {
      recordedByUserId: user.id,
      propertyId,
      type,
      direction: "OUTGOING",
      amount: validAmount,
      date: new Date(date),
      notes,
      unitId,
      method,
    },
  });

  const returnTo = str(formData, "returnTo") ?? (propertyId ? `/properties/${propertyId}` : "/transactions");
  revalidatePath(returnTo);
  redirect({ href: returnTo, locale });
}
