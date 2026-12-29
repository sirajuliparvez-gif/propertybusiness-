"use server";

import { dhakaISO, dhakaTodayISO } from "@/lib/dhaka-time";
import type { Prisma } from "@/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { redirect } from "@/i18n/navigation";

import { requireAdmin, requireCurrentUser } from "@/lib/auth/session";
import { checkMoveOutDate, isISODate, lastRentMonth, type MoveOutDateError } from "@/lib/move-out-date";
import { findSimilarTenants, nextMonthStartISO } from "@/lib/tenant-match";
import { readNewLeaseUnits } from "@/lib/new-lease-units";
import { splitAmount } from "@/lib/unit-split";
import { isMoveOutSettleMode, planMoveOutSettlement, type MoveOutSettleMode } from "@/lib/move-out-settlement";
import { leaseDuesSelect, leaseDuesUpTo, settleVacatedDepositInTx, writeDepositRefund, writeSettledDues, type MoveOutMethod, type VacatedDepositDone, type VacatedDepositErrorCode } from "@/lib/move-out-money";
import { recordAudit } from "@/lib/audit";
import { assertAmounts, moneyDate, parseMoneyAmount } from "@/lib/money-input";
import { localizedMutationPaths } from "@/lib/localized-revalidation";
import { getTenantProfile } from "@/lib/tenants-data";
import { MAX_UNIT_LABEL_LENGTH, normalizeUnitLabel, sortByUnitLabel, unitLabelKey } from "@/lib/unit-label-key";
function str(formData: FormData, key: string) {
  const v = formData.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

// The first guest with a booking not finished yet in this room: it cannot be closed or split under them.
async function bookedGuest(tx: Prisma.TransactionClient, unitId: string) {
  const stay = await tx.guestStay.findFirst({
    where: { unitId, status: { in: ["RESERVED", "CHECKED_IN"] } }, orderBy: { checkInDate: "asc" }, select: { guestName: true },
  });
  return stay?.guestName ?? null;
}

// Answers with the guest's name when the room is still booked; otherwise it is saved.
export async function updateUnitStatus(formData: FormData): Promise<{ guest: string }> {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const unitId = formData.get("unitId") as string;
  const propertyId = formData.get("propertyId") as string;
  const status = formData.get("status") === "INACTIVE" ? "INACTIVE" : "ACTIVE";
  if (!unitId || !propertyId) throw new Error("Missing unit or property id");

  const before = await prisma.unit.findUnique({ where: { id: unitId }, select: { label: true, status: true } });
  if (status === "INACTIVE" && await prisma.tenantLease.findFirst({ where: { unitId, status: "ACTIVE" }, select: { id: true } })) {
    throw new Error("This unit still has a tenant");
  }
  const guest = status === "INACTIVE" ? await bookedGuest(prisma, unitId) : null;
  if (guest) return { guest };
  await prisma.unit.update({ where: { id: unitId }, data: { status } });
  await recordAudit(user, {
    action: "unit.status",
    entity: "Unit",
    entityId: unitId,
    propertyId,
    summary: `Unit ${before?.label ?? unitId}: ${before?.status ?? "?"} -> ${status}`,
    details: { before: before?.status ?? null, after: status },
  });

  revalidatePath(`/properties/${propertyId}`);
  return redirect({ href: `/properties/${propertyId}`, locale });
}

// Vacating a tenant also settles their remaining downpayment/advance balance
// — in reality the company owes that money back once the tenant leaves. This
// records the refund as a real OUTGOING Transaction (DOWNPAYMENT_REFUND_TO_TENANT
// — a distinct type from MAINTENANCE_EXPENSE/OTHER/UTILITY_EXPENSE, so it never
// gets swept into the Expenses card or netProfit: returning a deposit isn't an
// operating cost, it's discharging a liability that was never "ours") and
// decrements the balance by exactly what was refunded — a partial refund
// (e.g. after deducting damages) is legitimate, so the amount is editable in
// the UI rather than always assumed to be the full balance.
export type VacateLeaseErrorCode = "alreadyDone" | "invalidPaymentDate" | "duesChanged" | MoveOutDateError;
// nextStart: first day of the month after the move-out, for seating the same tenant elsewhere.
export type VacateLeaseResult = { ok: true; tenantId: string; nextStart: string } | { ok: false; error: VacateLeaseErrorCode };

// Rent rows for months after the tenant's last month. A row with money on it blocks the change
// (that rent would vanish from the ledger); empty rows are removed so they are not counted as
// dues of a tenant who had already gone.
async function rentRowsAfter(tx: Prisma.TransactionClient, leaseId: string, lastMonth: string) {
  const rows = await tx.rentPayment.findMany({
    where: { tenantLeaseId: leaseId, month: { gt: lastMonth } },
    select: {
      id: true,
      month: true,
      paidAmount: true,
      _count: { select: { transactions: true, downpaymentAdjustments: true } },
    },
    orderBy: { month: "desc" },
  });
  const paid = rows.filter((row) => Number(row.paidAmount) > 0 || row._count.transactions > 0 || row._count.downpaymentAdjustments > 0);
  return {
    latestPaidMonth: paid[0]?.month ?? null,
    emptyRowIds: rows.filter((row) => !paid.includes(row)).map((row) => row.id),
  };
}

function paymentMethodOf(value: FormDataEntryValue | null): MoveOutMethod {
  return value === "CASH" || value === "BKASH" || value === "NAGAD" || value === "BANK" || value === "OTHER" ? value : null;
}

type MoveOutInput = {
  leaseId: string;
  propertyId: string;
  moveOutISO: string;
  // The day money changed hands (dues taken in cash, deposit returned).
  paymentISO: string;
  settleMode: MoveOutSettleMode;
  method: MoveOutMethod;
  // Refund asked for; capped at what the deposit still holds after any dues were taken from it.
  refundRequested: number;
  // The dues total the form showed; settling is refused if the books changed since.
  expectedDues: number | null;
};

type MoveOutDone = {
  ok: true;
  tenantId: string;
  unitId: string;
  depositBefore: number;
  duesSettled: number;
  duesLeft: number;
  refunded: number;
  // Deposit still held on the old lease after dues and refund.
  depositKept: number;
};

// `perLease` reads the per-unit fields of the "all units" form, named like "settleMode:<leaseId>".
function readMoveOutInput(formData: FormData, leaseId: string, propertyId: string, perLease = false): MoveOutInput {
  const own = (name: string) => (perLease ? `${name}:${leaseId}` : name);
  const settleRaw = formData.get(own("settleMode"));
  const refundRaw = str(formData, own("refundAmount"));
  const duesRaw = str(formData, own("expectedDues"));
  return {
    leaseId,
    propertyId,
    // Older forms without the field mean today.
    moveOutISO: str(formData, "moveOutDate") ?? dhakaTodayISO(),
    paymentISO: str(formData, "paymentDate") ?? dhakaTodayISO(),
    settleMode: isMoveOutSettleMode(settleRaw) ? settleRaw : "leave",
    method: paymentMethodOf(formData.get("refundMethod")),
    refundRequested: refundRaw ? Math.max(0, Number(refundRaw) || 0) : 0,
    expectedDues: duesRaw == null ? null : Number(duesRaw),
  };
}

// Marks a lease as moved out inside the caller's transaction: checks the date, settles rent owed
// up to the move-out month as asked, and refunds deposit. Shared by "Moved out" and "Move to
// another shop" so both follow exactly the same rules.
async function moveOutInTx(
  tx: Prisma.TransactionClient,
  user: { id: string },
  input: MoveOutInput,
): Promise<MoveOutDone | { ok: false; error: VacateLeaseErrorCode }> {
  const { leaseId, propertyId, moveOutISO, paymentISO, settleMode, method } = input;
  const lease = await tx.tenantLease.findFirst({
    where: { id: leaseId, status: "ACTIVE", unit: { unitType: { propertyId } } },
    select: { ...leaseDuesSelect, currentDownpaymentBalance: true, tenantId: true, unitId: true },
  });
  // Already vacated / stale reference — nothing is changed.
  if (!lease) return { ok: false, error: "alreadyDone" };
  if (!isISODate(paymentISO) || paymentISO > dhakaTodayISO()) return { ok: false, error: "invalidPaymentDate" };

  const lastMonth = lastRentMonth(moveOutISO);
  const later = isISODate(moveOutISO) ? await rentRowsAfter(tx, leaseId, lastMonth) : null;
  const dateError = checkMoveOutDate({
    moveOutISO,
    todayISO: dhakaTodayISO(),
    leaseStartISO: dhakaISO(lease.startDate),
    latestPaidMonth: later?.latestPaidMonth,
  });
  if (dateError) return { ok: false, error: dateError };

  const dues = leaseDuesUpTo(lease, new Date(moveOutISO), lastMonth);
  const depositBefore = Number(lease.currentDownpaymentBalance ?? 0);
  const plan = planMoveOutSettlement({ dues, deposit: depositBefore, mode: settleMode });
  // Like the arrears form, money is only applied to the dues the person actually saw. Checked
  // before anything is written: returning an error does not undo writes already made.
  if (settleMode !== "leave" && (input.expectedDues == null || Math.round(input.expectedDues * 100) !== Math.round(plan.total * 100))) {
    return { ok: false, error: "duesChanged" };
  }

  if (later?.emptyRowIds.length) await tx.rentPayment.deleteMany({ where: { id: { in: later.emptyRowIds } } });
  await tx.tenantLease.updateMany({
    where: { id: leaseId, status: "ACTIVE" },
    data: { status: "VACATED", movedOutAt: new Date(moveOutISO) },
  });
  const money = { leaseId, propertyId, userId: user.id, paidDate: new Date(paymentISO), method };
  if (settleMode !== "leave") {
    await writeSettledDues(tx, money, { source: settleMode, reason: "Move-out", dues, allocations: plan.allocations });
  }
  if (settleMode === "deposit" && plan.applied > 0) {
    await tx.tenantLease.update({ where: { id: leaseId }, data: { currentDownpaymentBalance: { decrement: plan.applied } } });
  }

  const refunded = Math.min(input.refundRequested, plan.depositLeft);
  if (refunded > 0) {
    await writeDepositRefund(tx, money, refunded);
    await tx.tenantLease.update({ where: { id: leaseId }, data: { currentDownpaymentBalance: { decrement: refunded } } });
  }
  return {
    ok: true,
    tenantId: lease.tenantId,
    unitId: lease.unitId,
    depositBefore,
    duesSettled: plan.applied,
    duesLeft: plan.stillDue,
    refunded,
    depositKept: Math.round((plan.depositLeft - refunded) * 100) / 100,
  };
}

export async function vacateTenantLease(formData: FormData): Promise<VacateLeaseResult> {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const leaseId = formData.get("leaseId") as string;
  const propertyId = formData.get("propertyId") as string;
  if (!leaseId || !propertyId) throw new Error("Missing lease or property id");
  const input = readMoveOutInput(formData, leaseId, propertyId);

  const done = await prisma.$transaction((tx) => moveOutInTx(tx, user, input));
  if (!done.ok) return done;
  await recordAudit(user, {
    action: "lease.vacate",
    entity: "TenantLease",
    entityId: leaseId,
    propertyId,
    summary: `Move-out on ${input.moveOutISO}, dues ${input.settleMode} ৳${done.duesSettled} (৳${done.duesLeft} left), deposit refunded ৳${done.refunded} of ৳${done.depositBefore}`,
    details: { movedOutOn: input.moveOutISO, settleMode: input.settleMode, ...done },
  });

  for (const path of [...localizedMutationPaths(locale, `/properties/${propertyId}`), `/${locale}/tenants`, `/${locale}/tenants/${leaseId}`, `/${locale}/vacant-units`]) {
    revalidatePath(path);
  }
  return { ok: true, tenantId: done.tenantId, nextStart: nextMonthStartISO(input.moveOutISO) };
}

// What these tenants still owe on their own utility bills, for the "moved out" forms.
export async function unpaidBillTotal(leaseIds: string[]): Promise<number> {
  await requireCurrentUser();
  const leases = await prisma.tenantLease.findMany({ where: { id: { in: leaseIds } }, select: { id: true, unitId: true, startDate: true } });
  if (leases.length === 0) return 0;
  const bills = await prisma.utilityBill.findMany({
    where: {
      status: { not: "PAID" }, paidByCompany: false,
      // A bill without a tenant on it is this tenant's when it is for their shop and their time.
      OR: leases.flatMap((lease) => [{ tenantLeaseId: lease.id }, { tenantLeaseId: null, unitId: lease.unitId, dueDate: { gte: lease.startDate } }]),
    },
    select: { amount: true, paidAmount: true },
  });
  return bills.reduce((sum, bill) => sum + Math.max(0, Math.round((Number(bill.amount) - Number(bill.paidAmount)) * 100)), 0) / 100;
}

// Every unit one tenant still rents in one market, with what each owes and holds, for the
// "all units have left" form. Worked out the same way as the single-unit form.
export async function listMoveOutAllLeases(tenantId: string, propertyId: string) {
  await requireCurrentUser();
  const leases = await prisma.tenantLease.findMany({
    where: { tenantId, status: "ACTIVE", unit: { unitType: { propertyId } } },
    select: { id: true },
  });
  const profiles = await Promise.all(leases.map((lease) => getTenantProfile(lease.id)));
  return sortByUnitLabel(
    profiles.filter((profile) => profile != null).map((profile) => ({
      leaseId: profile.id,
      unitLabel: profile.unitLabel,
      deposit: profile.currentDownpaymentBalance,
      dues: profile.overdueMonths.map((entry) => ({ month: entry.month, gap: entry.gap })),
      startISO: dhakaISO(profile.startDate),
    })),
    (lease) => lease.unitLabel,
  );
}

export type VacateAllErrorCode = VacateLeaseErrorCode | "notFound" | "unitsChanged";
export type VacateAllResult =
  | { ok: true; count: number; tenantId: string; nextStart: string }
  | { ok: false; error: VacateAllErrorCode; unitLabel?: string };

// Thrown inside the transaction so that one refused unit undoes every unit before it.
class MoveOutAllStop extends Error {
  constructor(readonly result: { ok: false; error: VacateAllErrorCode; unitLabel?: string }) {
    super(result.error);
  }
}

// One tenant leaving every unit they rent in a market at once: the same move-out as the single
// form for each unit (its own dues, deposit and refund), all in one transaction, so either every
// unit is emptied or none is.
export async function vacateAllTenantLeases(formData: FormData): Promise<VacateAllResult> {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const tenantId = str(formData, "tenantId");
  const propertyId = str(formData, "propertyId");
  const leaseIds = [...new Set(formData.getAll("leaseId").filter((v): v is string => typeof v === "string" && v !== ""))];
  if (!tenantId || !propertyId || leaseIds.length === 0) return { ok: false, error: "notFound" };
  const inputs = leaseIds.map((leaseId) => readMoveOutInput(formData, leaseId, propertyId, true));

  let done: { leaseId: string; unitLabel: string; input: MoveOutInput; result: MoveOutDone }[];
  try {
    done = await prisma.$transaction(async (tx) => {
      const active = await tx.tenantLease.findMany({
        where: { tenantId, status: "ACTIVE", unit: { unitType: { propertyId } } },
        select: { id: true, unit: { select: { label: true } } },
      });
      // The form must cover exactly the units still rented: one added or emptied meanwhile means
      // the person did not see what is about to happen.
      const activeIds = new Set(active.map((lease) => lease.id));
      if (active.length !== leaseIds.length || leaseIds.some((id) => !activeIds.has(id))) {
        throw new MoveOutAllStop({ ok: false, error: "unitsChanged" });
      }
      const labelOf = new Map(active.map((lease) => [lease.id, lease.unit.label]));
      const results = [];
      for (const input of inputs) {
        const result = await moveOutInTx(tx, user, input);
        const unitLabel = labelOf.get(input.leaseId) ?? "";
        if (!result.ok) throw new MoveOutAllStop({ ok: false, error: result.error, unitLabel });
        results.push({ leaseId: input.leaseId, unitLabel, input, result });
      }
      return results;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof MoveOutAllStop) return error.result;
    // Another payment or a second click got there first.
    if (error instanceof Error && "code" in error && (error.code === "P2034" || error.code === "P2002")) {
      return { ok: false, error: "unitsChanged" };
    }
    throw error;
  }

  const units = done.map((entry) => entry.unitLabel).join(", ");
  for (const { leaseId, unitLabel, input, result } of done) {
    await recordAudit(user, {
      action: "lease.vacate",
      entity: "TenantLease",
      entityId: leaseId,
      propertyId,
      summary: `Move-out of ${unitLabel} (all units together: ${units}) on ${input.moveOutISO}, dues ${input.settleMode} ৳${result.duesSettled} (৳${result.duesLeft} left), deposit refunded ৳${result.refunded} of ৳${result.depositBefore}`,
      details: { movedOutOn: input.moveOutISO, settleMode: input.settleMode, together: done.map((entry) => entry.leaseId), ...result },
    });
  }

  for (const path of [
    ...localizedMutationPaths(locale, `/properties/${propertyId}`),
    `/${locale}/tenants`,
    `/${locale}/vacant-units`,
    ...done.map((entry) => `/${locale}/tenants/${entry.leaseId}`),
  ]) {
    revalidatePath(path);
  }
  const moveOutISO = inputs[0].moveOutISO;
  return { ok: true, count: done.length, tenantId, nextStart: nextMonthStartISO(moveOutISO) };
}

export type SettleDepositErrorCode = VacatedDepositErrorCode;
export type SettleDepositResult = { ok: true } | { ok: false; error: SettleDepositErrorCode };

// For a tenant who has already left but whose deposit is still held: take unpaid rent from it,
// oldest month first (no cash entry), and/or give money back.
export async function settleVacatedDeposit(formData: FormData): Promise<SettleDepositResult> {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const leaseId = str(formData, "leaseId");
  const propertyId = str(formData, "propertyId");
  if (!leaseId || !propertyId) return { ok: false, error: "notFound" };
  const money = readMoveOutInput(formData, leaseId, propertyId);
  const expectedDeposit = str(formData, "expectedDeposit");

  let done: VacatedDepositDone;
  try {
    const result = await prisma.$transaction((tx) => settleVacatedDepositInTx(tx, user, {
      leaseId,
      propertyId,
      settleMode: money.settleMode === "deposit" ? "deposit" : "leave",
      refundRequested: money.refundRequested,
      paymentISO: money.paymentISO,
      method: money.method,
      expectedDeposit: expectedDeposit == null ? null : Number(expectedDeposit),
      expectedDues: money.expectedDues,
    }), { isolationLevel: "Serializable" });
    if (!result.ok) return result;
    done = result;
  } catch (error) {
    // Another payment or a second click got there first.
    if (!(error instanceof Error && "code" in error && (error.code === "P2034" || error.code === "P2002"))) throw error;
    return { ok: false, error: "changed" };
  }

  await recordAudit(user, {
    action: "lease.depositSettle",
    entity: "TenantLease",
    entityId: leaseId,
    propertyId,
    summary: `Deposit after move-out: ৳${done.duesSettled} taken for rent (৳${done.duesLeft} left), ৳${done.refunded} refunded of ৳${done.depositBefore}`,
    details: { paymentDate: money.paymentISO, method: money.method, ...done },
  });
  for (const path of [
    ...localizedMutationPaths(locale, `/properties/${propertyId}`),
    ...["/tenants", `/tenants/${leaseId}`, "/rent/arrears", "/rent/report", "/transactions"].map((path) => `/${locale}${path}`),
  ]) {
    revalidatePath(path);
  }
  return { ok: true };
}

export type VacantUnitChoice = {
  propertyId: string;
  propertyName: string;
  units: { id: string; label: string; unitTypeLabel: string; rent: number | null; rentFromLast: boolean; deposit: number | null }[];
};

// Empty, in-service units of every property, for the "move to another shop" picker.
export async function listVacantUnits(): Promise<VacantUnitChoice[]> {
  await requireCurrentUser();
  const properties = await prisma.property.findMany({
    where: { deletedAt: null },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      unitTypes: {
        orderBy: { label: "asc" },
        select: {
          label: true,
          tenantDefaultRentAmount: true,
          tenantDefaultDownpaymentAmount: true,
          units: {
            where: { status: "ACTIVE", tenantLeases: { none: { status: "ACTIVE" } } },
            orderBy: { label: "asc" },
            select: {
              id: true, label: true, tenantDefaultRentAmount: true, tenantDefaultDownpaymentAmount: true,
              tenantLeases: { orderBy: { startDate: "desc" }, take: 1, select: { monthlyRentAmount: true } },
            },
          },
        },
      },
    },
  });
  const money = (value: { toString(): string } | null) => (value == null ? null : Number(value));
  return properties
    .map((property) => ({
      propertyId: property.id,
      propertyName: property.name,
      units: sortByUnitLabel(property.unitTypes.flatMap((type) =>
        type.units.map((unit) => ({
          id: unit.id,
          label: unit.label,
          unitTypeLabel: type.label,
          // The rent set for the shop, else what the last tenant there paid.
          rent: money(unit.tenantDefaultRentAmount ?? type.tenantDefaultRentAmount ?? unit.tenantLeases[0]?.monthlyRentAmount ?? null),
          rentFromLast: (unit.tenantDefaultRentAmount ?? type.tenantDefaultRentAmount) == null && unit.tenantLeases.length > 0,
          deposit: money(unit.tenantDefaultDownpaymentAmount ?? type.tenantDefaultDownpaymentAmount),
        }))
      ), (unit) => unit.label),
    }))
    .filter((property) => property.units.length > 0);
}

export type ShiftTenantErrorCode = VacateLeaseErrorCode | "missingFields" | "unitTaken" | "startBeforeMoveOut" | "invalidAmount";
export type ShiftTenantResult =
  | { ok: true; newLeaseId: string }
  | { ok: false; error: ShiftTenantErrorCode }
  | Extract<AddTenantWarning, { error: "overlapUnit" }>;

// Moves a tenant from one shop to another in one step: the old lease is marked moved out (dues
// settled as asked), and a new lease for the same tenant starts in the chosen empty unit. The old
// deposit can be carried across — then no cash entry is written for it, because no money moved —
// or refunded. Only the extra deposit paid now is recorded as received.
export async function shiftTenant(formData: FormData): Promise<ShiftTenantResult> {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const leaseId = str(formData, "leaseId");
  const propertyId = str(formData, "propertyId");
  const newUnitId = str(formData, "newUnitId");
  const startISO = str(formData, "startDate");
  const rentText = parseMoneyAmount(str(formData, "monthlyRentAmount"));
  const rent = rentText == null ? null : Number(rentText);
  // Extra deposit paid now for the new shop; blank or 0 means none.
  const extraRaw = str(formData, "extraDeposit");
  const extraText = extraRaw == null || Number(extraRaw) === 0 ? "0" : parseMoneyAmount(extraRaw);
  const extraDeposit = extraText == null ? null : Number(extraText);
  const carryDeposit = formData.get("depositChoice") !== "refund";
  const confirmOverlap = formData.get("confirmOverlap") === "1";
  if (!leaseId || !propertyId || !newUnitId || !isISODate(startISO)) return { ok: false, error: "missingFields" };
  if (!rent || extraDeposit === null) return { ok: false, error: "invalidAmount" };

  const input = readMoveOutInput(formData, leaseId, propertyId);
  // Refund everything that is left, or nothing when the deposit is carried to the new shop.
  input.refundRequested = carryDeposit ? 0 : Number.MAX_SAFE_INTEGER;
  if (lastRentMonth(input.moveOutISO) >= startISO.slice(0, 7)) return { ok: false, error: "startBeforeMoveOut" };

  type Shifted = { newLeaseId: string; newPropertyId: string; done: MoveOutDone; carried: number };
  let shifted = null as Shifted | null;
  const result = await prisma.$transaction(async (tx): Promise<ShiftTenantResult> => {
    const newUnit = await tx.unit.findFirst({
      where: { id: newUnitId, status: "ACTIVE", unitType: { property: { deletedAt: null } } },
      select: { id: true, unitType: { select: { propertyId: true } } },
    });
    if (!newUnit || newUnitId === (await tx.tenantLease.findUnique({ where: { id: leaseId }, select: { unitId: true } }))?.unitId) {
      return { ok: false, error: "unitTaken" };
    }
    if (await tx.tenantLease.findFirst({ where: { unitId: newUnitId, status: "ACTIVE" }, select: { id: true } })) {
      return { ok: false, error: "unitTaken" };
    }
    if (!confirmOverlap) {
      const previous = await tx.tenantLease.findMany({
        where: { unitId: newUnitId, status: { not: "ACTIVE" } },
        select: { movedOutAt: true, endDate: true, tenant: { select: { name: true } } },
      });
      const clash = previous.find((lease) => {
        const end = leaseEndMonth(lease);
        return end !== null && end >= startISO.slice(0, 7);
      });
      if (clash) return { ok: false, error: "overlapUnit", month: leaseEndMonth(clash)!, tenantName: clash.tenant.name };
    }

    const done = await moveOutInTx(tx, user, input);
    if (!done.ok) return done;

    const carried = carryDeposit ? done.depositKept : 0;
    if (carried > 0) {
      // The deposit moves with the tenant; it is no longer held against the old shop.
      await tx.tenantLease.update({ where: { id: leaseId }, data: { currentDownpaymentBalance: { decrement: carried } } });
    }
    const totalDeposit = Math.round((carried + extraDeposit) * 100) / 100;
    // A tenant charged a service charge stays charged the same way in the new shop.
    const oldTax = await tx.tenantLease.findUnique({ where: { id: leaseId }, select: { serviceTaxPercent: true, serviceTaxFlatAmount: true } });
    const newLease = await tx.tenantLease.create({
      data: {
        serviceTaxPercent: oldTax?.serviceTaxPercent ?? null,
        serviceTaxFlatAmount: oldTax?.serviceTaxFlatAmount ?? null,
        unitId: newUnitId,
        tenantId: done.tenantId,
        monthlyRentAmount: rent,
        initialDownpaymentAmount: totalDeposit > 0 ? totalDeposit : null,
        currentDownpaymentBalance: totalDeposit > 0 ? totalDeposit : null,
        startDate: new Date(startISO),
        notes: carried > 0 ? `Deposit ৳${carried} carried over from the previous shop` : null,
      },
    });
    if (extraDeposit > 0) {
      await tx.transaction.create({
        data: {
          propertyId: newUnit.unitType.propertyId,
          type: "DOWNPAYMENT_RECEIVED_FROM_TENANT",
          direction: "INCOMING",
          amount: extraDeposit,
          method: input.method,
          tenantLeaseId: newLease.id,
          date: new Date(input.paymentISO),
          recordedByUserId: user.id,
        },
      });
    }
    shifted = { newLeaseId: newLease.id, newPropertyId: newUnit.unitType.propertyId, done, carried };
    return { ok: true, newLeaseId: newLease.id };
  });
  if (!result.ok || !shifted) return result;
  const { newLeaseId, newPropertyId, done, carried } = shifted;

  await recordAudit(user, {
    action: "lease.shift",
    entity: "TenantLease",
    entityId: leaseId,
    propertyId,
    summary: `Moved to another shop: old lease ended ${input.moveOutISO}, new lease from ${startISO} at ৳${rent}; deposit carried ৳${carried}, refunded ৳${done.refunded}, new ৳${extraDeposit}; dues ${input.settleMode} ৳${done.duesSettled} (৳${done.duesLeft} left)`,
    details: { newLeaseId, newUnitId, newPropertyId, startISO, rent, carried, extraDeposit, settleMode: input.settleMode, ...done },
  });
  for (const path of [
    ...localizedMutationPaths(locale, `/properties/${propertyId}`),
    ...localizedMutationPaths(locale, `/properties/${newPropertyId}`),
    `/${locale}/tenants`,
    `/${locale}/tenants/${leaseId}`,
    `/${locale}/vacant-units`,
  ]) {
    revalidatePath(path);
  }
  return result;
}

export type MoveOutDateResult = { ok: true } | { ok: false; error: "notFound" | MoveOutDateError };

// Corrects the day a former tenant left — for a move-out that was entered late, which charged
// rent for months the tenant was no longer there. Admin-only because it changes what is owed.
export async function updateMoveOutDate(formData: FormData): Promise<MoveOutDateResult> {
  const user = await requireAdmin();
  const locale = await getLocale();
  const leaseId = str(formData, "leaseId");
  const propertyId = str(formData, "propertyId");
  const moveOutISO = str(formData, "moveOutDate");
  if (!leaseId || !propertyId) return { ok: false, error: "notFound" };

  let change = null as { from: string | null; to: string } | null;
  const result = await prisma.$transaction(async (tx): Promise<MoveOutDateResult> => {
    const lease = await tx.tenantLease.findFirst({
      where: { id: leaseId, status: { not: "ACTIVE" }, unit: { unitType: { propertyId } } },
      select: { unitId: true, startDate: true, movedOutAt: true },
    });
    if (!lease) return { ok: false, error: "notFound" };
    const next = await tx.tenantLease.findFirst({
      where: { unitId: lease.unitId, id: { not: leaseId }, startDate: { gt: lease.startDate } },
      orderBy: { startDate: "asc" },
      select: { startDate: true },
    });
    const later = isISODate(moveOutISO) ? await rentRowsAfter(tx, leaseId, lastRentMonth(moveOutISO)) : null;
    const dateError = checkMoveOutDate({
      moveOutISO,
      todayISO: dhakaTodayISO(),
      leaseStartISO: dhakaISO(lease.startDate),
      nextLeaseStartISO: next ? dhakaISO(next.startDate) : null,
      latestPaidMonth: later?.latestPaidMonth,
    });
    if (dateError || !moveOutISO) return { ok: false, error: dateError ?? "invalidDate" };
    if (later?.emptyRowIds.length) await tx.rentPayment.deleteMany({ where: { id: { in: later.emptyRowIds } } });

    await tx.tenantLease.update({ where: { id: leaseId }, data: { movedOutAt: new Date(moveOutISO) } });
    change = { from: lease.movedOutAt ? dhakaISO(lease.movedOutAt) : null, to: moveOutISO };
    return { ok: true };
  });
  if (!result.ok || !change) return result;
  const { from, to } = change;

  await recordAudit(user, {
    action: "lease.moveOutDate",
    entity: "TenantLease",
    entityId: leaseId,
    propertyId,
    summary: `Move-out date changed from ${from ?? "none"} to ${to}`,
    details: change,
  });
  for (const path of [...localizedMutationPaths(locale, `/properties/${propertyId}`), `/${locale}/tenants`, `/${locale}/tenants/${leaseId}`, `/${locale}/vacant-units`, `/${locale}/rent/arrears`]) {
    revalidatePath(path);
  }
  return { ok: true };
}

export type AddTenantWarning =
  // The unit's previous tenant is still charged for the new tenant's first month (or later).
  | { ok: false; error: "overlapUnit"; month: string; tenantName: string; unitLabel?: string }
  // This tenant's former shop is still charged for the new shop's first month (or later).
  | { ok: false; error: "overlapTenant"; month: string; unitLabel: string; propertyName: string }
  // A tenant with the same name or phone number is already on record.
  | { ok: false; error: "duplicateTenant"; matches: { id: string; name: string; contactInfo: string | null }[] };

// Month key of the day a non-active lease stopped being charged.
function leaseEndMonth(lease: { movedOutAt: Date | null; endDate: Date | null }) {
  const end = lease.movedOutAt ?? lease.endDate;
  return end ? dhakaISO(end).slice(0, 7) : null;
}

// Saves the lease and redirects; returns only a warning the person must confirm first
// (sent back with confirmOverlap / confirmDuplicate set) or that changes what they meant to do.
export async function addTenantToUnit(formData: FormData): Promise<AddTenantWarning> {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const propertyId = formData.get("propertyId") as string;
  // One unit, or several let to the same tenant at once.
  const units = readNewLeaseUnits(formData);
  if (!units || !propertyId) throw new Error("Missing unit, property id or monthly rent");

  const tenantMode = formData.get("tenantMode") as string;
  const existingTenantId = str(formData, "tenantId");

  const downpaymentMethodRaw = formData.get("downpaymentMethod");
  const downpaymentMethod =
    downpaymentMethodRaw === "CASH" ||
    downpaymentMethodRaw === "BKASH" ||
    downpaymentMethodRaw === "NAGAD" ||
    downpaymentMethodRaw === "BANK" ||
    downpaymentMethodRaw === "BANK_CHECK" ||
    downpaymentMethodRaw === "OTHER"
      ? downpaymentMethodRaw
      : null;
  const startDate = str(formData, "startDate");
  const endDate = str(formData, "endDate");
  const notes = str(formData, "notes");

  // initialDownpaymentAmount is optional — some tenants aren't asked for an
  // advance at all; monthlyRentAmount and startDate stay required.
  if (!startDate) {
    throw new Error("Missing required lease fields");
  }
  if (tenantMode === "new" && !str(formData, "newTenantName")) {
    throw new Error("Tenant name is required");
  }
  if (tenantMode === "existing" && !existingTenantId) {
    throw new Error("Tenant selection is required");
  }

  // NID/photo attach to the TENANT record — only meaningful when actually
  // creating one here, not when reusing an existing tenant for a new lease.
  const nidDocumentUrl = tenantMode === "new" ? str(formData, "nidDocumentUrl") : null;
  const nidDocumentFileType = str(formData, "nidDocumentFileType");
  const tenantPhotoUrl = tenantMode === "new" ? str(formData, "tenantPhotoUrl") : null;
  const tenantPhotoFileType = str(formData, "tenantPhotoFileType");
  // The agreement copy attaches to the LEASE itself, so it applies either way.
  const agreementDocumentUrl = str(formData, "agreementDocumentUrl");
  const agreementDocumentFileType = str(formData, "agreementDocumentFileType");
  for (const unit of units) assertAmounts(unit.monthlyRentAmount, unit.initialDownpaymentAmount);
  const startMonth = startDate.slice(0, 7);
  const confirmOverlap = formData.get("confirmOverlap") === "1";
  const confirmDuplicate = formData.get("confirmDuplicate") === "1";

  const warning = await prisma.$transaction(async (tx): Promise<AddTenantWarning | null> => {
    // Every unit is checked before anything is written, so several units are added all or none.
    for (const { unitId } of units) {
      // The unit must belong to the property in the form, and must not already have an active tenant —
      // a double click or a stale page would otherwise create a second lease and a second deposit entry.
      const unit = await tx.unit.findFirst({ where: { id: unitId, unitType: { propertyId } }, select: { id: true, status: true, label: true } });
      if (!unit) throw new Error("Unit not found in this property");
      // A unit taken out of service or split into new units is not let.
      if (unit.status !== "ACTIVE") throw new Error("This unit is switched off");
      const occupied = await tx.tenantLease.findFirst({ where: { unitId, status: "ACTIVE" }, select: { id: true } });
      if (occupied) throw new Error("This unit already has an active tenant");

      if (!confirmOverlap) {
        // Rent is charged by whole month, so two leases sharing a month both owe it.
        const previous = await tx.tenantLease.findMany({
          where: { unitId, status: { not: "ACTIVE" } },
          select: { movedOutAt: true, endDate: true, tenant: { select: { name: true } } },
        });
        const clash = previous.find((lease) => {
          const end = leaseEndMonth(lease);
          return end !== null && end >= startMonth;
        });
        if (clash) {
          return { ok: false, error: "overlapUnit", month: leaseEndMonth(clash)!, tenantName: clash.tenant.name, unitLabel: units.length > 1 ? unit.label : undefined };
        }
      }
    }

    if (!confirmOverlap) {
      if (tenantMode === "existing" && existingTenantId) {
        const former = await tx.tenantLease.findMany({
          where: { tenantId: existingTenantId, status: { not: "ACTIVE" } },
          select: {
            movedOutAt: true,
            endDate: true,
            unit: { select: { label: true, unitType: { select: { property: { select: { name: true } } } } } },
          },
        });
        const own = former.find((lease) => {
          const end = leaseEndMonth(lease);
          return end !== null && end >= startMonth;
        });
        if (own) {
          return {
            ok: false,
            error: "overlapTenant",
            month: leaseEndMonth(own)!,
            unitLabel: own.unit.label,
            propertyName: own.unit.unitType.property.name,
          };
        }
      }
    }

    if (tenantMode === "new" && !confirmDuplicate) {
      const everyone = await tx.tenant.findMany({ select: { id: true, name: true, contactInfo: true } });
      const matches = findSimilarTenants(everyone, str(formData, "newTenantName")!, str(formData, "newTenantContact"));
      if (matches.length > 0) return { ok: false, error: "duplicateTenant", matches: matches.slice(0, 5) };
    }

    let tenantId = existingTenantId;
    if (tenantMode === "new") {
      const tenantType = formData.get("newTenantType") === "BUSINESS" ? "BUSINESS" : "INDIVIDUAL";
      const tenant = await tx.tenant.create({
        data: {
          name: str(formData, "newTenantName")!,
          contactInfo: str(formData, "newTenantContact"),
          type: tenantType,
          nidNumber: tenantType === "INDIVIDUAL" ? str(formData, "newTenantNid") : null,
          businessRegistrationNumber:
            tenantType === "BUSINESS" ? str(formData, "newTenantRegistration") : null,
          occupation: str(formData, "newTenantOccupation"),
        },
      });
      tenantId = tenant.id;

      if (nidDocumentUrl) {
        await tx.document.create({
          data: {
            ownerType: "TENANT",
            tenantId,
            fileUrl: nidDocumentUrl,
            fileType: nidDocumentFileType,
            label: "NID_CARD",
          },
        });
      }
      if (tenantPhotoUrl) {
        await tx.document.create({
          data: {
            ownerType: "TENANT",
            tenantId,
            fileUrl: tenantPhotoUrl,
            fileType: tenantPhotoFileType,
            label: "TENANT_PHOTO",
          },
        });
      }
    }
    if (!tenantId) throw new Error("Tenant required");

    for (const { unitId, monthlyRentAmount, initialDownpaymentAmount } of units) {
      const lease = await tx.tenantLease.create({
        data: {
          unitId,
          tenantId,
          initialDownpaymentAmount,
          currentDownpaymentBalance: initialDownpaymentAmount,
          monthlyRentAmount,
          startDate: new Date(startDate),
          endDate: endDate ? new Date(endDate) : undefined,
          notes,
        },
      });

      // Not income — this is the tenant's own deposit, held on the company's
      // behalf (a liability, refunded later via DOWNPAYMENT_REFUND_TO_TENANT).
      // Recorded for ledger/history purposes only.
      if (initialDownpaymentAmount && Number(initialDownpaymentAmount) > 0) {
        await tx.transaction.create({
          data: {
            propertyId,
            type: "DOWNPAYMENT_RECEIVED_FROM_TENANT",
            direction: "INCOMING",
            amount: initialDownpaymentAmount,
            method: downpaymentMethod,
            tenantLeaseId: lease.id,
            date: moneyDate(startDate),
            recordedByUserId: user.id,
          },
        });
      }

      if (agreementDocumentUrl) {
        await tx.document.create({
          data: {
            ownerType: "TENANT_LEASE",
            tenantLeaseId: lease.id,
            fileUrl: agreementDocumentUrl,
            fileType: agreementDocumentFileType,
            label: "AGREEMENT_COPY",
          },
        });
      }
    }
    return null;
  });
  if (warning) return warning;

  // Reachable from both a unit's own popup (per-property page) and the
  // cross-property global Add Tenant dialog on /tenants — each redirects
  // back to wherever it was submitted from, same as the other global-page
  // actions in this codebase.
  const returnTo = str(formData, "returnTo") ?? `/properties/${propertyId}`;
  revalidatePath(returnTo);
  return redirect({ href: returnTo, locale });
}

// Units of one property, flat and labelled, for the edit-bill dialog's unit
// picker — a read-only action, fetched when that dialog opens (the cross-
// property Utility Bills page has no unit list of its own to pass in).
export async function listPropertyUnits(propertyId: string) {
  await requireCurrentUser();
  if (!propertyId) return [];
  const unitTypes = await prisma.unitType.findMany({
    where: { propertyId },
    orderBy: { label: "asc" },
    select: {
      label: true,
      // Inactive units included: a bill can legitimately sit on one, and
      // omitting it would leave the picker unable to show its current value.
      units: {
        orderBy: { label: "asc" },
        select: {
          id: true,
          label: true,
          // Whoever currently rents the shop — pickers show its business
          // name next to the shop number.
          tenantLeases: {
            where: { status: "ACTIVE" },
            take: 1,
            select: { tenant: { select: { name: true } } },
          },
        },
      },
    },
  });
  return sortByUnitLabel(unitTypes.flatMap((ut) =>
    ut.units.map((u) => ({
      id: u.id,
      label: u.label,
      unitTypeLabel: ut.label,
      tenantName: u.tenantLeases[0]?.tenant.name ?? null,
    }))
  ), (unit) => unit.label);
}


export type AddUnitErrorCode = "missingLabel" | "labelTooLong" | "invalidRent" | "notFound" | "duplicateLabel";
export type AddUnitResult = { ok: true; label: string } | { ok: false; error: AddUnitErrorCode };

// Adds ONE unit to an existing unit type: only its number/name is needed, and it takes the
// type's size and rent unless a rent is given. A number that already exists in the property
// (in Bengali or English digits) is refused instead of creating a second one.
export async function addUnitToType(formData: FormData): Promise<AddUnitResult> {
  await requireCurrentUser();
  const locale = await getLocale();
  const propertyId = str(formData, "propertyId");
  const unitTypeId = str(formData, "unitTypeId");
  const label = normalizeUnitLabel(String(formData.get("label") ?? ""));
  const rentRaw = str(formData, "tenantDefaultRentAmount");

  if (!propertyId || !unitTypeId) return { ok: false, error: "notFound" };
  if (!label) return { ok: false, error: "missingLabel" };
  if (label.length > MAX_UNIT_LABEL_LENGTH) return { ok: false, error: "labelTooLong" };
  const rent = rentRaw == null ? null : parseMoneyAmount(rentRaw);
  if (rentRaw != null && !rent) return { ok: false, error: "invalidRent" };

  const result = await prisma.$transaction(async (tx): Promise<AddUnitResult> => {
    const unitType = await tx.unitType.findFirst({
      where: { id: unitTypeId, propertyId, property: { deletedAt: null } },
      select: { id: true },
    });
    if (!unitType) return { ok: false, error: "notFound" };

    const existing = await tx.unit.findMany({ where: { unitType: { propertyId } }, select: { label: true } });
    const key = unitLabelKey(label);
    if (existing.some((unit) => unitLabelKey(unit.label) === key)) return { ok: false, error: "duplicateLabel" };

    await tx.unit.create({
      data: { unitTypeId, label, tenantDefaultRentAmount: rent ?? undefined },
    });
    await tx.unitType.update({
      where: { id: unitTypeId },
      data: { unitCount: await tx.unit.count({ where: { unitTypeId } }) },
    });
    return { ok: true, label };
  });

  if (result.ok) {
    for (const path of [...localizedMutationPaths(locale, `/properties/${propertyId}`), `/${locale}/vacant-units`]) {
      revalidatePath(path);
    }
  }
  return result;
}


export type ReactivateLeaseErrorCode = "missingFields" | "notFound" | "unitOccupied" | "unitInactive";
export type ReactivateLeaseResult = { ok: true } | { ok: false; error: ReactivateLeaseErrorCode };

// Undoes a move-out done by mistake: the lease is active again and the unit is occupied again.
// The deposit refund that was recorded at move-out stays in the books and the deposit balance
// stays as it was after the refund — if money really went back to the tenant, that is true.
export async function reactivateTenantLease(formData: FormData): Promise<ReactivateLeaseResult> {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const leaseId = str(formData, "leaseId");
  const propertyId = str(formData, "propertyId");
  if (!leaseId || !propertyId) return { ok: false, error: "missingFields" };

  const result = await prisma.$transaction(async (tx): Promise<ReactivateLeaseResult & { tenantId?: string }> => {
    const lease = await tx.tenantLease.findFirst({
      where: { id: leaseId, status: "VACATED", unit: { unitType: { propertyId } } },
      select: { unitId: true, tenantId: true, unit: { select: { status: true } } },
    });
    if (!lease) return { ok: false, error: "notFound" };
    // A unit taken out of service (or split into new units) must not come back with a tenant
    // behind the person's back — it is switched on deliberately first.
    if (lease.unit.status !== "ACTIVE") return { ok: false, error: "unitInactive" };
    const occupied = await tx.tenantLease.findFirst({ where: { unitId: lease.unitId, status: "ACTIVE" }, select: { id: true } });
    if (occupied) return { ok: false, error: "unitOccupied" };

    await tx.tenantLease.update({ where: { id: leaseId }, data: { status: "ACTIVE", movedOutAt: null } });
    return { ok: true, tenantId: lease.tenantId };
  });

  if (!result.ok) return result;
  await recordAudit(user, {
    action: "lease.reactivate",
    entity: "TenantLease",
    entityId: leaseId,
    propertyId,
    summary: "Move-out undone, lease active again",
    details: { tenantId: result.tenantId },
  });
  for (const path of [...localizedMutationPaths(locale, `/properties/${propertyId}`), `/${locale}/vacant-units`, `/${locale}/tenants`, `/${locale}/tenants/${result.tenantId}`]) {
    revalidatePath(path);
  }
  return { ok: true };
}

export type SplitUnitErrorCode = "notFound" | "occupied" | "booked" | "tooFew" | "labelTooLong" | "duplicateLabel";
export type SplitUnitResult = { ok: true; labels: string[] } | { ok: false; error: SplitUnitErrorCode; label?: string };

// Splits one empty unit into several (e.g. "১-২" into "১" and "২"): the new units join the same
// unit type and the old one is switched off, so its history stays but it is no longer let.
export async function splitUnit(formData: FormData): Promise<SplitUnitResult> {
  const user = await requireCurrentUser();
  const locale = await getLocale();
  const unitId = str(formData, "unitId");
  const propertyId = str(formData, "propertyId");
  const labels = formData.getAll("label").map((value) => normalizeUnitLabel(String(value))).filter(Boolean);
  if (!unitId || !propertyId) return { ok: false, error: "notFound" };
  if (labels.length < 2) return { ok: false, error: "tooFew" };
  const tooLong = labels.find((label) => label.length > MAX_UNIT_LABEL_LENGTH);
  if (tooLong) return { ok: false, error: "labelTooLong", label: tooLong };

  const result = await prisma.$transaction(async (tx): Promise<SplitUnitResult & { oldLabel?: string }> => {
    const unit = await tx.unit.findFirst({
      where: { id: unitId, unitType: { propertyId, property: { deletedAt: null } } },
      select: {
        id: true, label: true, unitTypeId: true, ownerRentAmount: true, ownerDownpaymentAmount: true,
        unitType: { select: { ownerRentAmount: true, ownerDownpaymentAmount: true } },
      },
    });
    if (!unit) return { ok: false, error: "notFound" };
    if (await tx.tenantLease.findFirst({ where: { unitId, status: "ACTIVE" }, select: { id: true } })) {
      return { ok: false, error: "occupied" };
    }
    const guest = await bookedGuest(tx, unitId);
    if (guest) return { ok: false, error: "booked", label: guest };
    const taken = new Set(
      (await tx.unit.findMany({ where: { unitType: { propertyId }, id: { not: unitId } }, select: { label: true } })).map((u) => unitLabelKey(u.label))
    );
    const seen = new Set<string>();
    for (const label of labels) {
      const key = unitLabelKey(label);
      if (taken.has(key) || seen.has(key)) return { ok: false, error: "duplicateLabel", label };
      seen.add(key);
    }
    // The owner is paid the same after a split: the old unit's amounts are shared out, and the
    // switched-off unit (still counted in the owner's total) is set to zero.
    const rent = unit.ownerRentAmount ?? unit.unitType.ownerRentAmount;
    const advance = unit.ownerDownpaymentAmount ?? unit.unitType.ownerDownpaymentAmount;
    const rents = rent == null ? null : splitAmount(Number(rent), labels.length);
    const advances = advance == null ? null : splitAmount(Number(advance), labels.length);
    for (const [index, label] of labels.entries()) {
      await tx.unit.create({ data: { unitTypeId: unit.unitTypeId, label, ownerRentAmount: rents?.[index], ownerDownpaymentAmount: advances?.[index] } });
    }
    await tx.unit.update({
      where: { id: unitId },
      data: { status: "INACTIVE", ...(rents ? { ownerRentAmount: 0 } : {}), ...(advances ? { ownerDownpaymentAmount: 0 } : {}) },
    });
    await tx.unitType.update({
      where: { id: unit.unitTypeId },
      data: { unitCount: await tx.unit.count({ where: { unitTypeId: unit.unitTypeId } }) },
    });
    return { ok: true, labels, oldLabel: unit.label };
  });
  if (!result.ok) return result;

  await recordAudit(user, {
    action: "unit.split",
    entity: "Unit",
    entityId: unitId,
    propertyId,
    summary: `Unit ${result.oldLabel} split into ${labels.join(", ")}`,
    details: { from: result.oldLabel, into: labels },
  });
  for (const path of [...localizedMutationPaths(locale, `/properties/${propertyId}`), `/${locale}/vacant-units`]) {
    revalidatePath(path);
  }
  return { ok: true, labels };
}
