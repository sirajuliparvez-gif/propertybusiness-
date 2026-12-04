// The money writes shared by "Moved out" and the later deposit settlement of a tenant who has
// already left. Every function here runs inside the caller's database transaction.
import type { Prisma } from "@/generated/prisma/client";
import { dhakaISO, dhakaTodayISO } from "@/lib/dhaka-time";
import { isISODate, lastRentMonth } from "@/lib/move-out-date";
import { planMoveOutSettlement } from "@/lib/move-out-settlement";
import { paymentMonthDueDate } from "@/lib/payment-month";
import { buildRentLedger, overdueEntries, RENT_DUE_DAY, type RentLedgerEntry } from "@/lib/rent-ledger";
import { numericRentRates, rentTermsDueAmount, resolveRentTermsForMonth } from "@/lib/rent-terms";

export type MoveOutMethod = "CASH" | "BKASH" | "NAGAD" | "BANK" | "OTHER" | null;

// Pass as the lease `select` wherever rent owed by a leaving or departed tenant is worked out.
export const leaseDuesSelect = {
  startDate: true,
  monthlyRentAmount: true,
  serviceChargeType: true,
  serviceChargeValue: true,
  rentRates: { orderBy: { effectiveMonth: "asc" } },
  rentPayments: true,
} satisfies Prisma.TenantLeaseSelect;

type LeaseForDues = Prisma.TenantLeaseGetPayload<{ select: typeof leaseDuesSelect }>;

// Rent owed up to the move-out month, worked out the same way as everywhere else.
export function leaseDuesUpTo(lease: LeaseForDues, movedOutOn: Date, lastMonth: string): RentLedgerEntry[] {
  const fallback = {
    monthlyRentAmount: Number(lease.monthlyRentAmount),
    serviceChargeType: lease.serviceChargeType,
    serviceChargeValue: lease.serviceChargeValue == null ? null : Number(lease.serviceChargeValue),
  };
  const rates = numericRentRates(lease.rentRates);
  const payments = lease.rentPayments
    .filter((payment) => payment.month <= lastMonth)
    .map((payment) => ({ ...payment, dueAmount: Number(payment.dueAmount), paidAmount: Number(payment.paidAmount) }));
  return overdueEntries(buildRentLedger(
    lease.startDate,
    (month) => rentTermsDueAmount(resolveRentTermsForMonth(fallback, rates, month)),
    payments,
    movedOutOn,
    RENT_DUE_DAY,
  ));
}

type MoneyContext = {
  leaseId: string;
  propertyId: string;
  userId: string;
  paidDate: Date;
  method: MoveOutMethod;
};

// Marks the allocated months as paid. "deposit" writes a deposit adjustment per month (no money
// moved); "cash" writes one rent entry per month. The deposit balance is the caller's to lower.
export async function writeSettledDues(
  tx: Prisma.TransactionClient,
  { leaseId, propertyId, userId, paidDate, method }: MoneyContext,
  { source, reason, dues, allocations }: {
    source: "deposit" | "cash";
    reason: string;
    dues: RentLedgerEntry[];
    allocations: { month: string; amount: number }[];
  },
) {
  const duesByMonth = new Map(dues.map((due) => [due.month, due]));
  for (const allocation of allocations) {
    const due = duesByMonth.get(allocation.month)!;
    const settled = Math.round(allocation.amount * 100) === Math.round(due.gap * 100);
    const paidAmount = settled ? due.dueAmount : due.paidAmount + allocation.amount;
    const status = settled ? "PAID" : "PARTIAL";
    const rentPayment = due.rentPaymentId
      ? await tx.rentPayment.update({ where: { id: due.rentPaymentId }, data: { paidAmount, status, paidAt: paidDate } })
      : await tx.rentPayment.create({
          data: {
            tenantLeaseId: leaseId,
            month: due.month,
            dueDate: paymentMonthDueDate(due.month, RENT_DUE_DAY),
            dueAmount: due.dueAmount,
            paidAmount,
            status,
            paidAt: paidDate,
          },
        });
    if (source === "deposit") {
      await tx.downpaymentAdjustment.create({
        data: { tenantLeaseId: leaseId, rentPaymentId: rentPayment.id, amountAdjusted: allocation.amount, reason },
      });
    } else {
      await tx.transaction.create({
        data: {
          propertyId,
          type: "RENT_RECEIVED_FROM_TENANT",
          direction: "INCOMING",
          amount: allocation.amount,
          method,
          tenantLeaseId: leaseId,
          rentPaymentId: rentPayment.id,
          date: paidDate,
          recordedByUserId: userId,
        },
      });
    }
  }
}

// Deposit money handed back to the tenant. The deposit balance is the caller's to lower.
export async function writeDepositRefund(
  tx: Prisma.TransactionClient,
  { leaseId, propertyId, userId, paidDate, method }: MoneyContext,
  amount: number,
) {
  await tx.transaction.create({
    data: {
      propertyId,
      type: "DOWNPAYMENT_REFUND_TO_TENANT",
      direction: "OUTGOING",
      amount,
      method,
      tenantLeaseId: leaseId,
      date: paidDate,
      recordedByUserId: userId,
    },
  });
}

export type VacatedDepositInput = {
  leaseId: string;
  propertyId: string;
  // "deposit" takes unpaid rent from the deposit, oldest month first; "leave" only refunds.
  settleMode: "deposit" | "leave";
  // Refund asked for; capped at what the deposit still holds after any rent was taken from it.
  refundRequested: number;
  paymentISO: string;
  method: MoveOutMethod;
  // What the form showed. Anything different now means the books changed, or the same form
  // was sent twice, and nothing is written.
  expectedDeposit: number | null;
  expectedDues: number | null;
};

export type VacatedDepositErrorCode = "notFound" | "noMoveOutDate" | "invalidPaymentDate" | "changed" | "nothingToDo";

export type VacatedDepositDone = {
  ok: true;
  tenantId: string;
  depositBefore: number;
  duesSettled: number;
  duesLeft: number;
  refunded: number;
  depositKept: number;
  months: { month: string; amount: number }[];
};

const paisa = (value: number) => Math.round(value * 100);

// A tenant who has already left but whose deposit is still held: take unpaid rent from it and/or
// give the rest back, under the same rules as at move-out. Run it in a serializable transaction.
export async function settleVacatedDepositInTx(
  tx: Prisma.TransactionClient,
  user: { id: string },
  input: VacatedDepositInput,
): Promise<VacatedDepositDone | { ok: false; error: VacatedDepositErrorCode }> {
  const { leaseId, propertyId, settleMode, paymentISO, method } = input;
  const lease = await tx.tenantLease.findFirst({
    where: { id: leaseId, status: "VACATED", unit: { unitType: { propertyId } } },
    select: { ...leaseDuesSelect, tenantId: true, movedOutAt: true, endDate: true, currentDownpaymentBalance: true },
  });
  if (!lease) return { ok: false, error: "notFound" };
  if (!isISODate(paymentISO) || paymentISO > dhakaTodayISO()) return { ok: false, error: "invalidPaymentDate" };

  const depositBefore = Number(lease.currentDownpaymentBalance ?? 0);
  if (input.expectedDeposit == null || paisa(input.expectedDeposit) !== paisa(depositBefore)) return { ok: false, error: "changed" };

  // Without a leaving date there is no telling which months are owed.
  const movedOutOn = lease.movedOutAt ?? lease.endDate;
  if (!movedOutOn) return { ok: false, error: "noMoveOutDate" };
  const dues = leaseDuesUpTo(lease, movedOutOn, lastRentMonth(dhakaISO(movedOutOn)));
  const plan = planMoveOutSettlement({ dues, deposit: depositBefore, mode: settleMode });
  if (settleMode === "deposit" && (input.expectedDues == null || paisa(input.expectedDues) !== paisa(plan.total))) {
    return { ok: false, error: "changed" };
  }

  const requested = Number.isFinite(input.refundRequested) ? paisa(Math.max(0, input.refundRequested)) / 100 : 0;
  const refunded = Math.min(requested, plan.depositLeft);
  const taken = paisa(plan.applied + refunded) / 100;
  if (taken <= 0) return { ok: false, error: "nothingToDo" };

  // Lower the balance first, and only if it is still what was just read, so two requests can
  // never spend the same deposit.
  const lowered = await tx.tenantLease.updateMany({
    where: { id: leaseId, status: "VACATED", currentDownpaymentBalance: lease.currentDownpaymentBalance },
    data: { currentDownpaymentBalance: { decrement: taken } },
  });
  if (lowered.count !== 1) return { ok: false, error: "changed" };

  const money: MoneyContext = { leaseId, propertyId, userId: user.id, paidDate: new Date(paymentISO), method };
  await writeSettledDues(tx, money, { source: "deposit", reason: "After move-out", dues, allocations: plan.allocations });
  if (refunded > 0) await writeDepositRefund(tx, money, refunded);

  return {
    ok: true,
    tenantId: lease.tenantId,
    depositBefore,
    duesSettled: plan.applied,
    duesLeft: plan.stillDue,
    refunded,
    depositKept: paisa(depositBefore - taken) / 100,
    months: plan.allocations.map(({ month, amount }) => ({ month, amount })),
  };
}
