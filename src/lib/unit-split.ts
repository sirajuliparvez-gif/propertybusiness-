// An amount shared out over the units one unit is split into, to the paisa; the first takes
// the odd remainder, so the parts always add up to the whole.
export function splitAmount(amount: number, parts: number) {
  const cents = Math.round(amount * 100);
  const share = Math.floor(cents / parts);
  return Array.from({ length: parts }, (_, index) => (index === 0 ? cents - share * (parts - 1) : share) / 100);
}
