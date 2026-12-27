"use server";

import { dhakaISO, dhakaNow, dhakaMonthKey } from "@/lib/dhaka-time";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { redirect } from "@/i18n/navigation";
import { buildRentLedger, overdueEntries, totalOverdue, LEDGER_START_MONTH, SALARY_DUE_DAY } from "@/lib/rent-ledger";
import { resolvePaymentMonth } from "@/lib/payment-month";

import { requireCurrentUser } from "@/lib/auth/session";
import { parseMoneyAmount, isPastOrTodayDate } from "@/lib/money-input";
import { isRentPaymentSettled, remainingAmount } from "@/lib/payment-progress";
function str(formData: FormData, key: string) {
  const v = formData.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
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

  const methodRaw = formData.get("method");
  const method =
    methodRaw === "CASH" ||
    methodRaw === "BKASH" ||
    methodRaw === "NAGAD" ||
    methodRaw === "BANK" ||
    methodRaw === "OTHER"
      ? methodRaw
      : null;

  await prisma.$transaction(async (tx) => {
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
      : billingMonth && existing ? alreadyPaid : Number(employee.salaryAmount);
    // Someone let go can still be paid for the months up to the one they left in.
    const lastMonth = employee.status === "TERMINATED" && employee.terminatedAt ? dhakaISO(employee.terminatedAt).slice(0, 7) : dhakaMonthKey(dhakaNow());
    if (billingMonth && (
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

    await tx.transaction.create({
      data: {
        recordedByUserId: user.id,
        propertyId: employee.propertyId,
        type: "PAYROLL_EXPENSE",
        direction: "OUTGOING",
        amount,
        method,
        payrollRecordId: payrollRecord.id,
        date: paidDate,
      },
    });
  }, { isolationLevel: "Serializable" });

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
  let remaining = Number(validAmount);
  const paidDate = new Date(dateStr);

  const methodRaw = formData.get("method");
  const method =
    methodRaw === "CASH" ||
    methodRaw === "BKASH" ||
    methodRaw === "NAGAD" ||
    methodRaw === "BANK" ||
    methodRaw === "OTHER"
      ? methodRaw
      : null;

  await prisma.$transaction(async (tx) => {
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

    for (const entry of overdue) {
      if (remaining <= 0) break;
      const payThisMonth = Math.min(remaining, remainingAmount(entry.dueAmount, entry.paidAmount));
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

      await tx.transaction.create({
        data: {
          recordedByUserId: user.id,
          propertyId: employee.propertyId,
          type: "PAYROLL_EXPENSE",
          direction: "OUTGOING",
          amount: payThisMonth,
          method,
          payrollRecordId: payrollRecord.id,
          date: paidDate,
        },
      });

      remaining = remainingAmount(remaining, payThisMonth);
    }
  }, { isolationLevel: "Serializable" });

  const returnTo = str(formData, "returnTo") ?? (propertyId ? `/properties/${propertyId}` : "/employees");
  revalidatePath(returnTo);
  redirect({ href: returnTo, locale });
}
