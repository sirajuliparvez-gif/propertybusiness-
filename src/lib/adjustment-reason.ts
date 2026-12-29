// The app itself writes these two when a leaving tenant's advance pays their rent; anything else is
// a note somebody typed.
const WRITTEN_BY_APP: Record<string, string> = { "Move-out": "adjustReasonMoveOut", "After move-out": "adjustReasonAfterMoveOut" };

export function adjustmentReason(t: (key: string) => string, reason: string) {
  return WRITTEN_BY_APP[reason] ? t(WRITTEN_BY_APP[reason]) : reason;
}
