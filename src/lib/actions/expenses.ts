"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { redirect } from "@/i18n/navigation";

import { requireCurrentUser } from "@/lib/auth/session";
import { parseMoneyAmount, isPastOrTodayDate } from "@/lib/money-input";
import { readExpenseCategory } from "@/lib/expense-category";
import { parseVoucherItems } from "@/lib/expense-voucher";
import { saveOnce } from "@/lib/save-once";

const PAYMENT_METHODS = ["CASH", "BKASH", "NAGAD", "BANK", "BANK_CHECK", "OTHER"] as const;
const isPaymentMethod = (value: unknown): value is (typeof PAYMENT_METHODS)[number] =>
  typeof value === "string" && (PAYMENT_METHODS as readonly string[]).includes(value);

function str(formData: FormData, key: string) {
  const v = formData.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

// propertyId is null for a company-wide/office expense (rent isn't tied to
// any single property's P&L) — same nullable convention as company-staff
// Employee.propertyId. Reports already fold a null-propertyId
// MAINTENANCE_EXPENSE/OTHER transaction into the synthetic company row
// (reports-data.ts's COMPANY_KEY), so no reporting changes were needed.
//
// Every expense is saved with its bill (ExpenseVoucher): who was paid and, line by line, what for.
// With lines the amount is their total; without, the bill has one line, the note and the amount.
export async function addExpense(formData: FormData) {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const propertyId = str(formData, "propertyId");

  const kind = readExpenseCategory(str(formData, "expenseCategory"), str(formData, "ownCategory"));
  if (!kind) throw new Error("Missing expense category");
  const date = str(formData, "date");
  const notes = str(formData, "notes");
  const unitId = propertyId ? str(formData, "unitId") : null;
  const methodRaw = formData.get("method");
  const method = isPaymentMethod(methodRaw) ? methodRaw : null;
  const payeeName = str(formData, "payeeName")?.slice(0, 120) ?? null;
  const payeeContact = str(formData, "payeeContact")?.slice(0, 60) ?? null;
  const receiptUrlRaw = str(formData, "receiptUrl");
  // Only a real web address is kept: the bill shows it as a link and a picture.
  const receiptUrl = receiptUrlRaw?.startsWith("https://") ? receiptUrlRaw : null;
  const receiptFileType = receiptUrl ? str(formData, "receiptFileType") : null;

  // notes is required here (enforced client-side too): the category says what kind of expense it
  // was, the note what exactly, for anyone reviewing the ledger later.
  if (!date || !notes) throw new Error("Missing required expense fields");
  if (!isPastOrTodayDate(date)) throw new Error("Invalid expense date");

  const text = (key: string) => formData.getAll(key).map((value) => (typeof value === "string" ? value : ""));
  const descriptions = text("itemDescription");
  const quantities = text("itemQuantity");
  const prices = text("itemPrice");
  const parsed = parseVoucherItems(descriptions.map((description, index) => ({
    description, quantity: quantities[index] ?? "", unitPrice: prices[index] ?? "",
  })));
  if (!parsed.ok) throw new Error(`Invalid expense bill line: ${parsed.error}`);

  // Zero, negative, non-numeric or absurdly large amounts and future dates are refused here, not only in the form.
  const validAmount = parseMoneyAmount(parsed.items.length ? (parsed.totalCents / 100).toFixed(2) : str(formData, "amount") ?? "");
  if (!validAmount) throw new Error("Invalid expense amount");
  const items = parsed.items.length ? parsed.items : [{ description: notes.slice(0, 200), quantity: 1, unitPrice: Number(validAmount) }];

  if (unitId && !await prisma.unit.findFirst({ where: { id: unitId, unitType: { propertyId: propertyId! } }, select: { id: true } })) {
    throw new Error("Unit does not belong to this property");
  }

  const year = Number(date.slice(0, 4));
  // Two people saving at once can reach for the same number; the second simply takes the next.
  const { paymentReceiptId } = await saveOnce(str(formData, "requestId"), user.id, async (tx, entry) => {
    const last = await tx.expenseVoucher.aggregate({ where: { year }, _max: { serial: true } });
    const transaction = await tx.transaction.create({
      data: {
        ...entry,
        propertyId,
        type: kind.type,
        expenseCategory: kind.category,
        direction: "OUTGOING",
        amount: validAmount,
        date: new Date(date),
        notes,
        unitId,
        method,
      },
    });
    await tx.expenseVoucher.create({
      data: {
        year,
        serial: (last._max.serial ?? 0) + 1,
        transactionId: transaction.id,
        payeeName,
        payeeContact,
        receiptUrl,
        receiptFileType,
        items: {
          create: items.map((item, position) => ({
            position, description: item.description, quantity: item.quantity, unitPrice: item.unitPrice,
          })),
        },
      },
    });
  });

  // Only a path inside the app, never another site.
  const askedReturn = str(formData, "returnTo");
  const returnTo = askedReturn?.startsWith("/") && !askedReturn.startsWith("//")
    ? askedReturn : (propertyId ? `/properties/${propertyId}` : "/transactions");
  revalidatePath(returnTo);
  revalidatePath("/transactions");
  // Also after a repeat, when the bill was saved the first time.
  const voucher = formData.get("after") === "print"
    ? await prisma.expenseVoucher.findFirst({ where: { transaction: { paymentReceiptId } }, select: { id: true } }) : null;
  if (voucher) {
    redirect({ href: `/transactions/vouchers/${voucher.id}?back=${encodeURIComponent(returnTo)}&print=1`, locale });
  }
  redirect({ href: returnTo, locale });
}
