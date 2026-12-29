"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

import { requireAdmin } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit";
import { parseMoneyAmount, isPastOrTodayDate } from "@/lib/money-input";
import { saveOnce } from "@/lib/save-once";
import { readPaymentParts } from "@/lib/take-money";

function str(formData: FormData, key: string) {
  const v = formData.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

// The company owner/admin taking cash out of the office, or asking the
// company to pay a third party on their behalf — always propertyId null
// (never tied to a single property's P&L) and always TransactionType
// OWNER_WITHDRAWAL, which is deliberately excluded from every P&L
// classification list (reports-data.ts, transactions-data.ts) so it reduces
// cash flow but never reported net profit, same pass-through treatment as
// the DOWNPAYMENT_* types.
export async function recordOwnerWithdrawal(formData: FormData) {
  const user = await requireAdmin();
  const locale = await getLocale();

  const amount = str(formData, "amount");
  const date = str(formData, "date");
  const recipientName = str(formData, "recipientName");
  const notes = str(formData, "notes");

  if (!amount || !date || !recipientName) throw new Error("Missing required withdrawal fields");
  const validAmount = parseMoneyAmount(amount);
  if (!validAmount) throw new Error("Invalid withdrawal amount");
  if (!isPastOrTodayDate(date)) throw new Error("Invalid withdrawal date");

  const parts = readPaymentParts(str(formData, "payments"), Math.round(Number(validAmount) * 100));
  if (!parts) throw new Error("Invalid withdrawal payment methods");

  let firstId = "";
  const { saved } = await saveOnce(str(formData, "requestId"), user.id, async (tx, entry) => {
    firstId = "";
    for (const part of parts) {
      const { id } = await tx.transaction.create({
        data: {
          ...entry,
          propertyId: null,
          type: "OWNER_WITHDRAWAL",
          direction: "OUTGOING",
          amount: part.amountCents / 100,
          date: new Date(date),
          notes: [notes ? `${recipientName} — ${notes}` : recipientName, part.reference].filter(Boolean).join(" · "),
          method: part.method,
        },
      });
      firstId ||= id;
    }
  });
  if (saved) await recordAudit(user, {
    action: "ownerWithdrawal.create",
    entity: "Transaction",
    entityId: firstId,
    summary: `Owner withdrawal ৳${validAmount} to ${recipientName}`,
    details: { amount: validAmount, date, recipientName, parts },
  });

  const returnTo = str(formData, "returnTo") ?? "/transactions";
  revalidatePath(returnTo);
  redirect({ href: returnTo, locale });
}
