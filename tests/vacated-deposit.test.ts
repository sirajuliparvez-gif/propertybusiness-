import assert from "node:assert/strict";
import test from "node:test";

import { settleVacatedDepositInTx, type VacatedDepositInput } from "@/lib/move-out-money";
import { suggestedRefund } from "@/lib/move-out-settlement";

type Row = Record<string, unknown>;

// A stand-in for the database transaction: one lease that left in November 2026 owing
// October and November rent, and a record of everything written to it.
function fakeLease(over: { deposit?: number | null; status?: string; movedOutAt?: Date | null; payments?: Row[]; balanceMoved?: boolean } = {}) {
  const lease = {
    tenantId: "tenant1",
    status: over.status ?? "VACATED",
    startDate: new Date("2026-10-01"),
    movedOutAt: over.movedOutAt === undefined ? new Date("2026-11-20") : over.movedOutAt,
    endDate: null,
    monthlyRentAmount: 60000,
    serviceChargeType: null,
    serviceChargeValue: null,
    rentRates: [],
    rentPayments: over.payments ?? [],
    currentDownpaymentBalance: over.deposit === undefined ? 200000 : over.deposit,
  };
  const written = { created: [] as Row[], updated: [] as Row[], adjustments: [] as Row[], transactions: [] as Row[] };
  const tx = {
    tenantLease: {
      findFirst: async ({ where }: { where: { status: string } }) => (lease.status === where.status ? { ...lease } : null),
      updateMany: async ({ where, data }: { where: { currentDownpaymentBalance: number | null }; data: { currentDownpaymentBalance: { decrement: number } } }) => {
        if (over.balanceMoved || where.currentDownpaymentBalance !== lease.currentDownpaymentBalance) return { count: 0 };
        lease.currentDownpaymentBalance = Number(lease.currentDownpaymentBalance) - data.currentDownpaymentBalance.decrement;
        return { count: 1 };
      },
    },
    rentPayment: {
      create: async ({ data }: { data: Row }) => { written.created.push(data); return { id: `new-${data.month}` }; },
      update: async ({ where, data }: { where: { id: string }; data: Row }) => { written.updated.push({ id: where.id, ...data }); return { id: where.id }; },
    },
    downpaymentAdjustment: { create: async ({ data }: { data: Row }) => { written.adjustments.push(data); } },
    transaction: { create: async ({ data }: { data: Row }) => { written.transactions.push(data); } },
  };
  return { lease, written, tx: tx as unknown as Parameters<typeof settleVacatedDepositInTx>[0] };
}

const input = (over: Partial<VacatedDepositInput> = {}): VacatedDepositInput => ({
  leaseId: "lease1",
  propertyId: "property1",
  settleMode: "deposit",
  refundRequested: 0,
  paymentISO: "2026-12-01",
  method: "CASH",
  expectedDeposit: 200000,
  expectedDues: 120000,
  ...over,
});

const user = { id: "user1" };
const nothingWritten = { created: [], updated: [], adjustments: [], transactions: [] };

test("unpaid rent is taken from the deposit, oldest first, with no cash entry", async () => {
  const { lease, written, tx } = fakeLease();
  const done = await settleVacatedDepositInTx(tx, user, input());
  assert.ok(done.ok);
  assert.deepEqual([done.duesSettled, done.duesLeft, done.refunded, done.depositKept], [120000, 0, 0, 80000]);
  assert.equal(lease.currentDownpaymentBalance, 80000);
  assert.deepEqual(written.adjustments.map((a) => [a.rentPaymentId, a.amountAdjusted]), [["new-2026-10", 60000], ["new-2026-11", 60000]]);
  assert.deepEqual(written.created.map((row) => [row.month, row.paidAmount, row.status]), [["2026-10", 60000, "PAID"], ["2026-11", 60000, "PAID"]]);
  assert.equal(written.transactions.length, 0);
});

test("what is left after the rent can be refunded, and only that is a cash entry", async () => {
  const { lease, written, tx } = fakeLease();
  const done = await settleVacatedDepositInTx(tx, user, input({ refundRequested: 80000 }));
  assert.ok(done.ok);
  assert.deepEqual([done.duesSettled, done.refunded, done.depositKept], [120000, 80000, 0]);
  assert.equal(lease.currentDownpaymentBalance, 0);
  assert.deepEqual(written.transactions.map((row) => [row.type, row.direction, row.amount, row.recordedByUserId]), [
    ["DOWNPAYMENT_REFUND_TO_TENANT", "OUTGOING", 80000, "user1"],
  ]);
});

test("a refund can never be more than what the deposit still holds", async () => {
  const { lease, tx } = fakeLease();
  const done = await settleVacatedDepositInTx(tx, user, input({ refundRequested: 999999 }));
  assert.ok(done.ok);
  assert.equal(done.refunded, 80000);
  assert.equal(lease.currentDownpaymentBalance, 0);
});

test("a small deposit pays what it can and the rest stays due", async () => {
  const { lease, written, tx } = fakeLease({ deposit: 70000 });
  const done = await settleVacatedDepositInTx(tx, user, input({ expectedDeposit: 70000, refundRequested: 5000 }));
  assert.ok(done.ok);
  assert.deepEqual([done.duesSettled, done.duesLeft, done.refunded, done.depositKept], [70000, 50000, 0, 0]);
  assert.equal(lease.currentDownpaymentBalance, 0);
  assert.deepEqual(written.created.map((row) => [row.month, row.paidAmount, row.status]), [["2026-10", 60000, "PAID"], ["2026-11", 10000, "PARTIAL"]]);
  assert.equal(written.transactions.length, 0);
});

test("a part-paid month is topped up, and months after leaving are not charged", async () => {
  const row = (month: string, paidAmount: number) => ({ id: `row-${month}`, month, dueDate: new Date(`${month}-10`), dueAmount: 60000, paidAmount, status: paidAmount ? "PARTIAL" : "UNPAID", paidAt: null });
  const { written, tx } = fakeLease({ payments: [row("2026-10", 45000), row("2026-12", 0)] });
  const done = await settleVacatedDepositInTx(tx, user, input({ expectedDues: 75000 }));
  assert.ok(done.ok);
  assert.deepEqual(done.months, [{ month: "2026-10", amount: 15000 }, { month: "2026-11", amount: 60000 }]);
  assert.deepEqual(written.updated.map((update) => [update.id, update.paidAmount, update.status]), [["row-2026-10", 60000, "PAID"]]);
  assert.deepEqual(written.created.map((created) => created.month), ["2026-11"]);
});

test("money can be refunded while the rent stays due", async () => {
  const { lease, written, tx } = fakeLease();
  const done = await settleVacatedDepositInTx(tx, user, input({ settleMode: "leave", refundRequested: 30000 }));
  assert.ok(done.ok);
  assert.deepEqual([done.duesSettled, done.duesLeft, done.refunded, done.depositKept], [0, 120000, 30000, 170000]);
  assert.equal(lease.currentDownpaymentBalance, 170000);
  assert.equal(written.adjustments.length + written.created.length, 0);
});

test("sending the same form twice writes only once", async () => {
  const { lease, written, tx } = fakeLease();
  const form = input({ settleMode: "leave", refundRequested: 30000 });
  assert.ok((await settleVacatedDepositInTx(tx, user, form)).ok);
  assert.deepEqual(await settleVacatedDepositInTx(tx, user, form), { ok: false, error: "changed" });
  assert.equal(written.transactions.length, 1);
  assert.equal(lease.currentDownpaymentBalance, 170000);
});

test("nothing is written when the deposit changes while saving", async () => {
  const { written, tx } = fakeLease({ balanceMoved: true });
  assert.deepEqual(await settleVacatedDepositInTx(tx, user, input({ refundRequested: 80000 })), { ok: false, error: "changed" });
  assert.deepEqual(written, nothingWritten);
});

test("nothing is written when the request does not match the books", async () => {
  const refusals: [Parameters<typeof fakeLease>[0], Partial<VacatedDepositInput>, string][] = [
    [{}, { expectedDues: 60000 }, "changed"],
    [{}, { expectedDeposit: null }, "changed"],
    [{ status: "ACTIVE" }, {}, "notFound"],
    [{ movedOutAt: null }, {}, "noMoveOutDate"],
    [{}, { paymentISO: "2999-01-01" }, "invalidPaymentDate"],
    [{}, { settleMode: "leave" }, "nothingToDo"],
    [{ deposit: null }, { expectedDeposit: 0, refundRequested: 100 }, "nothingToDo"],
  ];
  for (const [lease, form, error] of refusals) {
    const { written, tx } = fakeLease(lease);
    assert.deepEqual(await settleVacatedDepositInTx(tx, user, input(form)), { ok: false, error });
    assert.deepEqual(written, nothingWritten);
  }
});

test("rent left owing is held back from the refund the form fills in", () => {
  assert.equal(suggestedRefund({ total: 120000, depositLeft: 200000 }, "leave"), 80000);
  assert.equal(suggestedRefund({ total: 120000, depositLeft: 50000 }, "leave"), 0);
  assert.equal(suggestedRefund({ total: 120000, depositLeft: 80000 }, "deposit"), 80000);
});
