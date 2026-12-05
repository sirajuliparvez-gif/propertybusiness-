import { formatTaka, monthLabel } from "@/lib/format";
import type { RentCash } from "@/lib/rent-cash";

// The small line under the "money received" figure: which months' rent it is made of.
export function rentCashNote(t: (key: string, values: Record<string, string>) => string, cash: RentCash, month: string, locale: string) {
  return [
    cash.current ? t("rentCashPart", { month: monthLabel(month, locale), amount: formatTaka(cash.current) }) : null,
    cash.earlier ? t("rentCashEarlier", { amount: formatTaka(cash.earlier) }) : null,
    cash.later ? t("rentCashLater", { amount: formatTaka(cash.later) }) : null,
  ].filter(Boolean).join(" · ") || undefined;
}

// "Bills X included, Y in total" — only when some bill money arrived too.
export function rentBillNote(t: (key: string, values: Record<string, string>) => string, rent: number, bills: number) {
  if (!bills) return undefined;
  const total = (Math.round(rent * 100) + Math.round(bills * 100)) / 100;
  return t("rentCashWithBills", { bill: formatTaka(bills), total: formatTaka(total) });
}
