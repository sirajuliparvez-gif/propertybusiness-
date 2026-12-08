import type { Prisma } from "@/generated/prisma/client";

// A printed bill's receipt keeps its own tally of what was received (RentBillReceiptCheck).
// When money on that receipt is taken back — a rent payment deleted, a bill payment reversed —
// the tally must stop counting it, or the receipt keeps claiming money that never came.

export type RemovedReceiptMoney = {
  // The rent month ("2026-11") or the utility bill id the money was paid against.
  id: string;
  utility: boolean;
  cents: number;
};

type Line = { id?: unknown; utilityType?: unknown; paidCents?: unknown };

export function receiptCheckAfterRemoval(
  check: { receivedCents: number; lines: Prisma.JsonValue },
  removed: RemovedReceiptMoney[],
) {
  const lines = Array.isArray(check.lines)
    ? check.lines.map((raw) => {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
        const line = raw as Line;
        const cents = removed
          .filter((item) => item.id === line.id && item.utility === !!line.utilityType)
          .reduce((sum, item) => sum + item.cents, 0);
        return cents && typeof line.paidCents === "number"
          ? { ...raw, paidCents: Math.max(0, line.paidCents - cents) }
          : raw;
      })
    : undefined;
  const receivedCents = Math.max(0, check.receivedCents - removed.reduce((sum, item) => sum + item.cents, 0));
  return { receivedCents, lines };
}

// Call after the money's transactions are deleted: drops the tally when nothing is left on the
// receipt, otherwise takes the removed money off it.
export async function removeFromReceiptCheck(
  tx: Pick<Prisma.TransactionClient, "rentBillReceiptCheck" | "transaction">,
  receiptId: string | null,
  removed: RemovedReceiptMoney[],
) {
  if (!receiptId || !removed.length) return;
  const check = await tx.rentBillReceiptCheck.findUnique({ where: { receiptId } });
  if (!check) return;
  if (!await tx.transaction.count({ where: { paymentReceiptId: receiptId } })) {
    await tx.rentBillReceiptCheck.delete({ where: { receiptId } });
    return;
  }
  const next = receiptCheckAfterRemoval(check, removed);
  await tx.rentBillReceiptCheck.update({
    where: { receiptId },
    data: { receivedCents: next.receivedCents, ...(next.lines ? { lines: next.lines as Prisma.InputJsonValue } : {}) },
  });
}
