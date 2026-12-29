"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { saveOnce } from "@/lib/save-once";
import { readPaymentParts } from "@/lib/take-money";
import { recordAudit } from "@/lib/audit";
import { requireCurrentUser } from "@/lib/auth/session";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { localizedMutationPaths } from "@/lib/localized-revalidation";
import { isPastOrTodayDate, parseMoneyAmount } from "@/lib/money-input";
import { isPaymentMonth } from "@/lib/payment-month";
import { prisma } from "@/lib/prisma";
import { isOfficeBillType, officePaymentType } from "@/lib/utility-office";

export type OfficePaymentResult = { ok: true } | { ok: false; error: "missing" | "badAmount" | "badWays" | "badDate" | "notFound" };

const text = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" && value.trim() ? value.trim() : null;
};

// Money paid to the electricity, gas or water office for one market's (or the office's own) bill.
export async function recordOfficePayment(formData: FormData): Promise<OfficePaymentResult> {
  const user = await requireCurrentUser();
  const [place, type, month, date] = ["place", "type", "month", "date"].map((key) => text(formData, key));
  const whose = text(formData, "whose");
  if (!place || !isOfficeBillType(type) || (place !== "COMPANY" && whose !== "tenants" && whose !== "ours")) {
    return { ok: false, error: "missing" };
  }
  if (!isPaymentMonth(month) || month > dhakaTodayISO().slice(0, 7)) return { ok: false, error: "missing" };
  if (!isPastOrTodayDate(date)) return { ok: false, error: "badDate" };
  const amount = parseMoneyAmount(text(formData, "amount"));
  if (!amount) return { ok: false, error: "badAmount" };
  const parts = readPaymentParts(text(formData, "payments"), Math.round(Number(amount) * 100));
  if (!parts) return { ok: false, error: "badWays" };
  const propertyId = place === "COMPANY" ? null : place;
  if (propertyId && !await prisma.property.findFirst({ where: { id: propertyId, deletedAt: null }, select: { id: true } })) {
    return { ok: false, error: "notFound" };
  }

  const note = text(formData, "notes")?.slice(0, 200) ?? null;
  let firstId = "";
  const { saved } = await saveOnce(text(formData, "requestId"), user.id, async (tx, entry) => {
    firstId = "";
    for (const part of parts) {
      const { id } = await tx.transaction.create({
        data: {
          ...entry, propertyId, type: officePaymentType(whose === "tenants", propertyId), direction: "OUTGOING",
          amount: part.amountCents / 100, method: part.method, date: new Date(date!), expenseCategory: type, billMonth: month,
          notes: [note, part.reference].filter(Boolean).join(" · ") || null,
        },
      });
      firstId ||= id;
    }
  });
  if (saved) await recordAudit(user, {
    action: "utilityOffice.pay", entity: "Transaction", entityId: firstId, propertyId,
    summary: `৳${amount} ${type} ${month}`, details: { amount, type, month, date, whose, note, parts },
  });
  const locale = await getLocale();
  for (const path of [...localizedMutationPaths(locale, "/utility-bills/office"), `/${locale}/transactions`, `/${locale}/money`]) revalidatePath(path);
  if (propertyId) revalidatePath(`/${locale}/properties/${propertyId}`);
  return { ok: true };
}
