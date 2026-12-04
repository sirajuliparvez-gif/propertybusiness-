import { allocateRentPayment } from "@/lib/rent-ledger";

// What happens to rent still owed when a tenant leaves:
//   leave   — stays owed (shown in red on the "Moved out" list, collectable later)
//   deposit — taken from the deposit, oldest month first, the same way Rent Collection's
//             "adjust from deposit" does it (no cash entry; the deposit goes down)
//   cash    — received in cash now, one rent entry per month like the arrears form
export type MoveOutSettleMode = "leave" | "deposit" | "cash";

export function isMoveOutSettleMode(value: unknown): value is MoveOutSettleMode {
  return value === "leave" || value === "deposit" || value === "cash";
}

type DueMonth = { month: string; gap: number };

const round = (value: number) => Math.round(value * 100) / 100;

// Only the months up to the move-out month are owed.
export function duesUpTo<T extends DueMonth>(dues: T[], lastMonth: string): T[] {
  return dues.filter((due) => due.month <= lastMonth && due.gap > 0);
}

export function planMoveOutSettlement({ dues, deposit, mode }: { dues: DueMonth[]; deposit: number; mode: MoveOutSettleMode }) {
  const total = round(dues.reduce((sum, due) => sum + due.gap, 0));
  const available = Math.max(0, deposit);
  const applied = mode === "deposit" ? round(Math.min(total, available)) : mode === "cash" ? total : 0;
  return {
    total,
    applied,
    allocations: allocateRentPayment(dues, applied),
    stillDue: round(total - applied),
    // What can still be refunded after the deposit paid the dues.
    depositLeft: round(mode === "deposit" ? available - applied : available),
  };
}

// The refund the forms fill in. Rent left owing is held back; the person can still change it.
export function suggestedRefund(plan: { total: number; depositLeft: number }, mode: MoveOutSettleMode) {
  return mode === "leave" ? Math.max(0, round(plan.depositLeft - plan.total)) : plan.depositLeft;
}
