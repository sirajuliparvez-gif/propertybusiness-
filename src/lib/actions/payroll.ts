"use server";

import { dhakaISO, dhakaNow, dhakaMonthKey } from "@/lib/dhaka-time";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { redirect } from "@/i18n/navigation";
import { buildRentLedger, overdueEntries, totalOverdue, LEDGER_START_MONTH, SALARY_DUE_DAY } from "@/lib/rent-ledger";
import { isPaymentMonth, resolvePaymentMonth } from "@/lib/payment-month";
import { salaryAdvanceMonths } from "@/lib/salary-advance";

import { requireCurrentUser } from "@/lib/auth/session";
import { parseMoneyAmount, isPastOrTodayDate } from "@/lib/money-input";
import { saveOnce } from "@/lib/save-once";
import { INCOMING_METHODS, readPaymentParts, splitByPart, type PaymentPart } from "@/lib/take-money";
import { isRentPaymentSettled, remainingAmount } from "@/lib/payment-progress";

function str(formData: FormData, key: string) {
  const v = formData.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

// One month's salary to one person, in the caller's transaction. Every way of paying a chosen
// month goes through here, so the same limits hold for one person and for everyone at once.
async function payMonthSalary(tx: Prisma.TransactionClient, { employeeId, month, monthPicked, amount, parts, paidDate, entry }: {
  employeeId: string;
  month: string;
  // The month was chosen on screen, not read from the payment date.
  monthPicked: boolean;
  amount: number;
  // How it was paid; together they make `amount`.
  parts: PaymentPart[];
  paidDate: Date;
  // Who wrote it, and the form it came from.
  entry: { recordedByUserId: string; paymentReceiptId?: string };
}) {
  const employee = await tx.employee.findUnique({ where: { id: employeeId }, select: { salaryAmount: true, joinedAt: true, status: true, terminatedAt: true, propertyId: true } });
  if (!employee) throw new Error("Employee not found");
  // A second payment toward the same month ADDS to what was already paid and a
  // fully settled month refuses more — overwriting amountPaid while still
  // writing a fresh Transaction double-counted the expense (same flaw as rent).
  const existing = await tx.payrollRecord.findUnique({
    where: { employeeId_month: { employeeId, month } },
    select: { amountPaid: true, dueAmount: true },
  });
  const alreadyPaid = existing ? Number(existing.amountPaid) : 0;
  // Keep the salary snapshotted the first time the month was touched.
  const dueAmount = existing?.dueAmount != null
    ? Number(existing.dueAmount)
    : monthPicked && existing ? alreadyPaid : Number(employee.salaryAmount);
  // Someone let go can still be paid for the months up to the one they left in; staff still
  // working can also be paid a few months ahead.
  const currentMonth = dhakaMonthKey(dhakaNow());
  const lastMonth = employee.status === "TERMINATED" && employee.terminatedAt
    ? dhakaISO(employee.terminatedAt).slice(0, 7)
    : employee.status === "ACTIVE" ? salaryAdvanceMonths(currentMonth).at(-1)! : currentMonth;
  if (monthPicked && (
    employee.status === "INACTIVE" ||
    month > lastMonth ||
    (!existing && (month < LEDGER_START_MONTH || month < dhakaISO(employee.joinedAt).slice(0, 7)))
  )) {
    throw new Error("Salary payment is not allowed for this employee or month");
  }
  // The cap applies with or without a billing month: a payment can never exceed what is still owed
  // for the month, otherwise the expense is booked higher than the salary.
  if (amount > remainingAmount(dueAmount, alreadyPaid)) {
    throw new Error("Salary payment exceeds the outstanding amount for this month");
  }
  if (existing && isRentPaymentSettled(dueAmount, alreadyPaid)) {
    throw new Error("Salary for this month is already fully paid");
  }
  const totalPaid = Math.round((alreadyPaid + amount) * 100) / 100;
  const status = isRentPaymentSettled(dueAmount, totalPaid) ? "PAID" : "PARTIAL";

  const payrollRecord = await tx.payrollRecord.upsert({
    where: { employeeId_month: { employeeId, month } },
    update: { dueAmount, amountPaid: totalPaid, status, paidAt: paidDate },
    create: {
      employeeId,
      month,
      // The month's real deadline (the 15th), not the day the money was handed over.
      dueDate: new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, SALARY_DUE_DAY),
      dueAmount,
      amountPaid: totalPaid,
      status,
      paidAt: paidDate,
    },
  });

  for (const part of parts) await tx.transaction.create({
    data: {
      ...entry,
      propertyId: employee.propertyId,
      type: "PAYROLL_EXPENSE",
      direction: "OUTGOING",
      amount: part.amountCents / 100,
      method: part.method,
      notes: part.reference,
      payrollRecordId: payrollRecord.id,
      date: paidDate,
    },
  });
}

// Records this month's salary as paid to an employee. dueAmount snapshots
// the employee's current salaryAmount the first time this month's record is
// touched (so a later raise doesn't retroactively change what an old month
// owed — same reasoning as RentPayment.dueAmount). Status now genuinely
// reflects amount vs. due instead of always writing PAID, so an employee
// paid less than their full salary correctly shows PARTIAL rather than a
// false "settled".
export async function recordPayrollPayment(formData: FormData) {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const propertyId = str(formData, "propertyId"); // null for company staff
  const employeeId = formData.get("employeeId") as string;
  if (!employeeId) throw new Error("Missing employee id");

  const dateStr = str(formData, "date");
  const amountStr = str(formData, "amount");
  if (!dateStr || !amountStr) throw new Error("Missing required payment fields");
  const validAmount = parseMoneyAmount(amountStr);
  if (!isPastOrTodayDate(dateStr) || !validAmount) {
    throw new Error("Invalid salary payment");
  }
  const amount = Number(validAmount);
  const billingMonth = str(formData, "billingMonth");
  const month = resolvePaymentMonth(billingMonth, dateStr);
  const paidDate = new Date(dateStr);

  const parts = readPaymentParts(str(formData, "payments"), Math.round(Number(validAmount) * 100));
  if (!parts) throw new Error("Invalid salary payment methods");

  await saveOnce(str(formData, "requestId"), user.id, (tx, entry) => payMonthSalary(tx, {
    employeeId, month, monthPicked: !!billingMonth, amount, parts, paidDate, entry,
  }));

  const returnTo = str(formData, "returnTo") ?? (propertyId ? `/properties/${propertyId}` : "/employees");
  revalidatePath(returnTo.split("?")[0]);
  redirect({ href: returnTo, locale });
}

// Settles back salary in one go — a lump sum applied oldest-month first
// across however many months are actually overdue (real PayrollRecord rows
// AND months nobody ever recorded, per rent-ledger.ts — reused here as-is,
// its "monthly recurring due" logic is identical for salary and rent).
// Mirrors recordOverdueRentPayment exactly.
export async function recordOverduePayrollPayment(formData: FormData) {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const propertyId = str(formData, "propertyId"); // null for company staff
  const employeeId = formData.get("employeeId") as string;
  if (!employeeId) throw new Error("Missing employee id");

  const dateStr = str(formData, "date");
  const amountStr = str(formData, "amount");
  if (!dateStr || !amountStr) throw new Error("Missing required payment fields");
  const validAmount = parseMoneyAmount(amountStr);
  if (!validAmount) throw new Error("Invalid salary payment amount");
  if (!isPastOrTodayDate(dateStr)) throw new Error("Invalid salary payment date");
  const paidDate = new Date(dateStr);

  const parts = readPaymentParts(str(formData, "payments"), Math.round(Number(validAmount) * 100));
  if (!parts) throw new Error("Invalid salary payment methods");

  await saveOnce(str(formData, "requestId"), user.id, async (tx, written) => {
    let remaining = Number(validAmount);
    const employee = await tx.employee.findUnique({ where: { id: employeeId } });
    if (!employee) throw new Error("Employee not found");

    const existingPayments = await tx.payrollRecord.findMany({
      where: { employeeId },
      select: { id: true, month: true, dueDate: true, dueAmount: true, amountPaid: true, status: true, paidAt: true },
    });
    const asOf = employee.status === "ACTIVE" ? dhakaNow() : (employee.terminatedAt ?? dhakaNow());
    const ledger = buildRentLedger(
      employee.joinedAt,
      Number(employee.salaryAmount),
      existingPayments.map((pr) => ({
        id: pr.id,
        month: pr.month,
        dueDate: pr.dueDate,
        dueAmount: pr.dueAmount != null ? Number(pr.dueAmount) : Number(pr.amountPaid),
        paidAmount: Number(pr.amountPaid),
        status: pr.status === "PENDING" ? "UNPAID" : pr.status,
        paidAt: pr.paidAt,
      })),
      asOf,
      SALARY_DUE_DAY
    );
    const overdue = overdueEntries(ledger); // oldest month first
    if (overdue.length === 0) throw new Error("No overdue salary for this employee");
    if (remaining > totalOverdue(ledger)) {
      throw new Error("Amount exceeds total overdue salary");
    }

    // Oldest month first, and the ways of paying shared out in the same order.
    const plan: { entry: (typeof overdue)[number]; payThisMonth: number; amountCents: number }[] = [];
    for (const entry of overdue) {
      if (remaining <= 0) break;
      const payThisMonth = Math.min(remaining, remainingAmount(entry.dueAmount, entry.paidAmount));
      plan.push({ entry, payThisMonth, amountCents: Math.round(payThisMonth * 100) });
      remaining = remainingAmount(remaining, payThisMonth);
    }
    const pieces = splitByPart(plan, parts);
    for (const planned of plan) {
      const { entry, payThisMonth } = planned;
      const newPaidAmount = Math.round((entry.paidAmount + payThisMonth) * 100) / 100;
      const newStatus = isRentPaymentSettled(entry.dueAmount, newPaidAmount) ? "PAID" : "PARTIAL";

      const payrollRecord = entry.rentPaymentId
        ? await tx.payrollRecord.update({
            where: { id: entry.rentPaymentId },
            data: { amountPaid: newPaidAmount, status: newStatus, paidAt: paidDate },
          })
        : await tx.payrollRecord.create({
            data: {
              employeeId,
              month: entry.month,
              dueDate: entry.dueDate,
              dueAmount: entry.dueAmount,
              amountPaid: newPaidAmount,
              status: newStatus,
              paidAt: paidDate,
            },
          });

      for (const part of pieces.get(planned)!) await tx.transaction.create({
        data: {
          ...written,
          propertyId: employee.propertyId,
          type: "PAYROLL_EXPENSE",
          direction: "OUTGOING",
          amount: part.amountCents / 100,
          method: part.method,
          notes: part.reference,
          payrollRecordId: payrollRecord.id,
          date: paidDate,
        },
      });
    }
  });

  const returnTo = str(formData, "returnTo") ?? (propertyId ? `/properties/${propertyId}` : "/employees");
  revalidatePath(returnTo);
  redirect({ href: returnTo, locale });
}

// The same month's salary to several people. Each is saved on their own, so one person whose
// salary changed or was paid meanwhile does not stop the others; they come back in `failed`.
export async function payManySalaries({ month, date, method: methodRaw, people }: {
  month: string;
  date: string;
  method: string;
  // `owed` is what the screen showed, and so what the person pressing the button agreed to.
  people: { id: string; owed: number }[];
}) {
  const user = await requireCurrentUser();
  const method = INCOMING_METHODS.find((value) => value === methodRaw);
  if (!isPaymentMonth(month) || !isPastOrTodayDate(date) || !method || !people.length || people.length > 500) throw new Error("Invalid salary payment");
  // An advance is given to one person at a time, never to everyone.
  if (month > dhakaMonthKey(dhakaNow())) throw new Error("Invalid salary payment");
  const paidDate = new Date(date);
  const failed: string[] = [];
  let paid = 0;
  let total = 0;
  for (const person of new Map(people.map((item) => [item.id, item])).values()) {
    const amount = Number(parseMoneyAmount(String(person.owed)) ?? 0);
    try {
      if (!amount) throw new Error("Invalid salary payment");
      await prisma.$transaction((tx) => payMonthSalary(tx, {
        employeeId: person.id, month, monthPicked: true, amount, paidDate, entry: { recordedByUserId: user.id },
        parts: [{ method, reference: null, amountCents: Math.round(amount * 100) }],
      }), { isolationLevel: "Serializable" });
      paid += 1;
      total = Math.round((total + amount) * 100) / 100;
    } catch (error) {
      console.error("Salary not paid", person.id, error);
      failed.push(person.id);
    }
  }
  const locale = await getLocale();
  for (const path of ["/employees", "/employees/report", "/transactions", "/money"]) revalidatePath(`/${locale}${path}`);
  return { paid, total, failed };
}
