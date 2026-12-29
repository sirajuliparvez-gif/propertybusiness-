import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { validReceiptRequestId } from "@/lib/receipt-request";

// Saves money once per form. The form sends the same id when it is pressed again after the answer
// was lost, and every entry `save` writes carries that id, so a repeat finds the first one and
// writes nothing. `saved` is false then. Two people saving at the same moment is tried again.
export async function saveOnce(
  requestId: string | null,
  userId: string,
  save: (tx: Prisma.TransactionClient, entry: { paymentReceiptId: string; recordedByUserId: string }) => Promise<void>,
) {
  if (!validReceiptRequestId(requestId)) throw new Error("Invalid request id");
  const entry = { paymentReceiptId: requestId ?? randomUUID(), recordedByUserId: userId };
  for (let attempt = 1; ; attempt++) {
    try {
      const saved = await prisma.$transaction(async (tx) => {
        if (requestId && await tx.transaction.findFirst({ where: entry, select: { id: true } })) return false;
        await save(tx, entry);
        return true;
      }, { isolationLevel: "Serializable" });
      return { saved, paymentReceiptId: entry.paymentReceiptId };
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : null;
      if (attempt === 3 || (code !== "P2034" && code !== "P2002")) throw error;
    }
  }
}
