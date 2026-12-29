// The "take money" form: one list of dues, one amount. Works out which due each taka goes to.

export type TakeLine = { key: string; month: string; remainingCents: number };

// Fills the lines in order (the list is oldest first). Whatever is left over is returned.
export function spreadReceived(lines: TakeLine[], receivedCents: number) {
  let leftCents = receivedCents;
  const paid = new Map<string, number>();
  for (const line of lines) {
    const cents = Math.min(line.remainingCents, leftCents);
    paid.set(line.key, cents);
    leftCents -= cents;
  }
  return { paid, leftCents };
}

// Where money over the ticked dues would go: unticked dues first (oldest first), then the coming
// months' rent. Returns null when even 36 months ahead cannot hold it.
export function placeExtra(extraCents: number, unticked: TakeLine[], advance: TakeLine[]) {
  const { paid, leftCents } = spreadReceived([...unticked, ...advance], extraCents);
  if (leftCents > 0) return null;
  return [...unticked, ...advance].flatMap((line) => {
    const cents = paid.get(line.key)!;
    return cents > 0 ? [{ key: line.key, month: line.month, cents }] : [];
  });
}

// Money that came in more than one way (part bank, part cash, part bKash) on one receipt.
export const INCOMING_METHODS = ["CASH", "BKASH", "NAGAD", "BANK", "BANK_CHECK", "OTHER"] as const;
export type IncomingMethod = (typeof INCOMING_METHODS)[number];
export const isPaymentMethod = (value: unknown): value is IncomingMethod => (INCOMING_METHODS as readonly unknown[]).includes(value);
// `reference`: a bKash TrxID, a cheque or a bank slip number.
export type PaymentPart = { method: IncomingMethod; reference: string | null; amountCents: number };
export const REFERENCE_MAX = 60;

// The one box left empty takes what the others leave of the total. `null` marks a part with no
// usable amount yet; differenceCents is how far the parts are from the total (0 when they fit).
export function fillParts(typed: string[], totalCents: number) {
  const cents = typed.map((value) => (value === "" ? null : /^\d+(\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 100) : null));
  const sumCents = cents.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const empty = typed.flatMap((value, index) => (value === "" ? [index] : []));
  const autoIndex = empty.length === 1 && sumCents < totalCents ? empty[0] : -1;
  if (autoIndex >= 0) cents[autoIndex] = totalCents - sumCents;
  const filled = cents.every((value) => value != null && value > 0);
  const differenceCents = autoIndex >= 0 ? 0 : sumCents - totalCents;
  return { cents, autoIndex, differenceCents, ready: filled && differenceCents === 0 };
}

// The form posts [{method, amount: "7000", reference?}]. They must add up to the money being taken.
export function readPaymentParts(input: string | null, totalCents: number): PaymentPart[] | null {
  let rows: unknown;
  try {
    rows = JSON.parse(input ?? "null");
  } catch {
    return null;
  }
  if (!Array.isArray(rows) || !rows.length || rows.length > 10) return null;
  const parts: PaymentPart[] = [];
  for (const row of rows) {
    const { method, amount, reference } = (row ?? {}) as Record<string, unknown>;
    const known = INCOMING_METHODS.find((value) => value === method);
    if (!known || typeof amount !== "string" || !/^\d+(\.\d{1,2})?$/.test(amount)) return null;
    if (reference != null && (typeof reference !== "string" || reference.trim().length > REFERENCE_MAX)) return null;
    const amountCents = Math.round(Number(amount) * 100);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return null;
    parts.push({ method: known, reference: (reference as string | undefined)?.trim() || null, amountCents });
  }
  return parts.reduce((sum, part) => sum + part.amountCents, 0) === totalCents ? parts : null;
}

// Shares the parts out over the charges in order, so each charge knows which money paid it. A
// charge paid from two parts gets two entries.
export function splitByPart<T extends { amountCents: number }>(charges: T[], parts: PaymentPart[]) {
  const left = parts.map((part) => part.amountCents);
  let index = 0;
  return new Map(charges.map((charge) => {
    const pieces: PaymentPart[] = [];
    let open = charge.amountCents;
    while (open > 0 && index < parts.length) {
      const amountCents = Math.min(open, left[index]);
      if (amountCents > 0) pieces.push({ ...parts[index], amountCents });
      open -= amountCents;
      left[index] -= amountCents;
      if (left[index] === 0) index += 1;
    }
    return [charge, pieces] as const;
  }));
}
