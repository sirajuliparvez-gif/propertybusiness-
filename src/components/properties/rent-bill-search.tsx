import { getLocale, getTranslations } from "next-intl/server";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { rentBillMarketCode } from "@/lib/rent-bill-number";
import { monthLabel } from "@/lib/format";

export async function RentBillSearch({ markets, month, months, query, marketId, billMonth, error }: {
  markets: { id: string; name: string; billMarketCode: number }[];
  month: string;
  // Months to pick from (newest first); a plain list reads in Bengali, the browser's month box does not.
  months: string[];
  query?: string;
  marketId?: string;
  billMonth?: string;
  error?: string;
}) {
  const [t, locale] = await Promise.all([getTranslations("Properties"), getLocale()]);

  return (
    // Folded by default: most days people pick the tenant from the list below, and an open
    // bill-number form at the top pushed that list off a phone screen.
    <details open={Boolean(query || error)} className="mb-4 rounded-lg border bg-card print:hidden">
    <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
      <Search className="mr-1.5 inline size-3.5" />{t("rentBillSearchTitle")}
    </summary>
    <form action={`/${locale}/rent`} method="get" role="search" aria-label={t("rentBillSearchTitle")}
      className="space-y-2 border-t p-3">
      <input type="hidden" name="month" value={month} />
      <p className="text-xs text-muted-foreground">{t("rentBillSearchHint")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Input key={`bill-search:${query ?? ""}`} className="min-w-40 flex-1" name="billSearch" aria-label={t("cashMemoBillNumber")}
          placeholder="R-M01-202611-0001" defaultValue={query ?? ""} maxLength={48} required />
        <select name="billMarket" aria-label={t("rentBillSearchMarket")} defaultValue={marketId ?? ""}
          className="h-8 max-w-full rounded-lg border bg-background px-2 text-sm sm:max-w-64">
          <option value="">{t("rentBillSearchMarket")}</option>
          {markets.map(({ id, name, billMarketCode }) => (
            <option key={id} value={id}>{rentBillMarketCode(billMarketCode)} · {name}</option>
          ))}
        </select>
        <select key={`bill-month:${billMonth ?? month}`} name="billMonth" aria-label={t("invoiceBillMonth")} defaultValue={billMonth ?? month}
          className="h-8 rounded-lg border bg-background px-2 text-sm">
          {[...new Set([billMonth ?? month, ...months])].map((option) => (
            <option key={option} value={option}>{monthLabel(option, locale)}</option>
          ))}
        </select>
        <Button type="submit" size="sm"><Search className="size-4" />{t("rentBillSearchSubmit")}</Button>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{t(error)}</p> : null}
    </form>
    </details>
  );
}
