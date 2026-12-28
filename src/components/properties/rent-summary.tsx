import { useLocale, useTranslations } from "next-intl";
import { SummaryCard } from "@/components/summary-card";
import { RentCashNote } from "@/components/properties/rent-cash-note";
import { formatTaka, monthLabel } from "@/lib/format";
import { isMonthPastDue, RENT_DUE_DAY } from "@/lib/rent-ledger";
import type { RentCash } from "@/lib/rent-cash";

// One month's rent in one card, the same on the rent page and the phone dashboard: what is still
// to come leads, because that is the work left.
export function RentSummary({ month, totalDue, totalCollected, totalRemaining, collectionRate, cash, billCash }: {
  month: string;
  totalDue: number;
  totalCollected: number;
  totalRemaining: number;
  collectionRate: number;
  cash: RentCash;
  billCash: number;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  // This month's rent isn't late until the 10th, so it shows amber until then.
  const pastDue = isMonthPastDue(month, RENT_DUE_DAY);
  const label = monthLabel(month, locale);

  return (
    <SummaryCard
      label={t("rentSummaryLeft", { month: label })}
      value={formatTaka(totalRemaining)}
      tone={totalRemaining <= 0 ? "default" : pastDue ? "destructive" : "warning"}
      progress={{ pct: collectionRate, label: t("collectionRate") }}
      note={<>
        {t("rentSummaryRate", { rate: collectionRate })}
        {totalRemaining > 0 && !pastDue ? ` · ${t("collectionDueBy", { day: RENT_DUE_DAY })}` : ""}
      </>}
      items={[
        { label: t("rentSummaryTotal"), value: formatTaka(totalDue) },
        { label: t("rentSummaryCollected"), value: formatTaka(totalCollected), tone: "success" },
        { label: t("rentSummaryCash", { month: label }), value: formatTaka(cash.total) },
      ]}
    >
      {cash.total > 0 || billCash > 0 ? (
        <details className="group text-xs text-muted-foreground">
          <summary className="cursor-pointer py-1 text-sm text-primary">{t("rentSummaryCashDetails", { month: label })}</summary>
          <RentCashNote cash={cash} bills={billCash} month={month} className="pt-1 text-sm" />
        </details>
      ) : null}
    </SummaryCard>
  );
}
