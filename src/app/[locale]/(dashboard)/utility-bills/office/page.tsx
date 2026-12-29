import { ArrowLeft } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/page-header";
import { DeleteTransactionButton } from "@/components/properties/delete-transaction-button";
import { OfficePaymentDialog } from "@/components/properties/office-payment-dialog";
import { ReportMonthSelect } from "@/components/properties/report-month-select";
import { SummaryCard } from "@/components/summary-card";
import { Card } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { formatDate, formatTaka, monthLabel } from "@/lib/format";
import { paymentMethodLabel } from "@/lib/payment-method";
import { utilityTypeLabels } from "@/lib/transaction-type-labels";
import { getUtilityOffice } from "@/lib/utility-office-data";
import { cn } from "@/lib/utils";

// Bills paid to the electricity, gas and water offices: what tenants gave for a month's bills,
// what was handed over, and what is still in hand, market by market.
export default async function UtilityOfficePage({ searchParams }: { searchParams: Promise<{ month?: string; add?: string }> }) {
  const { month: asked, add } = await searchParams;
  const [t, locale, user, data] = await Promise.all([getTranslations("Properties"), getLocale(), getCurrentUser(), getUtilityOffice(asked)]);
  const { month, markets, payments } = data;
  const admin = user?.role === "ADMIN";
  const sum = (key: "collected" | "paid" | "ownCost" | "inHand") => markets.reduce((total, row) => total + Math.round(row[key] * 100), 0) / 100;
  const [collected, paid, ownCost] = [sum("collected"), sum("paid"), sum("ownCost")];
  const inHand = sum("inHand");
  const path = `/utility-bills/office?month=${month}`;
  const inHandOf = new Map(markets.map((row) => [row.propertyId, row.inHand]));

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5">
      <Link href={`/utility-bills?month=${month}`} className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground max-md:py-1">
        <ArrowLeft className="size-4" />{t("utilityBillsSection")}
      </Link>
      <PageHeader
        title={t("officePayTitle")}
        subtitle={t("officePaySubtitle")}
        month={<ReportMonthSelect month={month} months={data.months} basePath="/utility-bills/office" label={t("officePayMonth")} />}
        actions={<OfficePaymentDialog key={`${month}-${add}`} month={month} currentMonth={data.currentMonth} dismissTo={add ? path : undefined}
          places={data.properties.map((row) => ({ ...row, inHand: inHandOf.get(row.id) ?? 0 }))} shares={data.shares} />}
      />

      <SummaryCard
        label={t(inHand < 0 ? "officePayAhead" : "officePayInHand")}
        value={formatTaka(Math.abs(inHand), 2)}
        tone={inHand < 0 ? "destructive" : "default"}
        note={t(inHand < 0 ? "officePayAheadNote" : "officePayInHandNote", { month: monthLabel(month, locale) })}
        items={[
          { label: t("officePayCollected"), value: formatTaka(collected, 2), tone: "success" },
          { label: t("officePayPaid"), value: formatTaka(paid, 2) },
          ...(ownCost > 0 ? [{ label: t("officePayOwnCost"), value: formatTaka(ownCost, 2), tone: "destructive" as const }] : []),
        ]}
      />

      {markets.length ? (
        <Card className="gap-0 overflow-hidden p-0">
          <h2 className="border-b bg-muted/40 px-4 py-3 font-semibold">{t("officePayByMarket")}</h2>
          <ul className="divide-y">
            {markets.map((row) => (
              <li key={row.propertyId ?? "office"} className="grid gap-x-4 gap-y-1 px-4 py-3 text-sm sm:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))] sm:items-baseline">
                <span className="font-medium">
                  {row.name ?? t("officePayOwnOffice")}
                  {row.share > 0 ? <span className="block text-xs font-normal text-muted-foreground">{t("officePayShareOf", { amount: formatTaka(row.share, 2) })}</span> : null}
                  {row.ownCost > row.share ? <span className="block text-xs font-normal text-muted-foreground">{t("officePayOwnCostOf", { amount: formatTaka(Math.round((row.ownCost - row.share) * 100) / 100, 2) })}</span> : null}
                </span>
                {row.propertyId ? ([
                  ["officePayCollected", row.collected, ""],
                  ["officePayPaid", row.paid, ""],
                  [row.inHand < 0 ? "officePayAhead" : "officePayInHand", Math.abs(row.inHand), row.inHand < 0 ? "text-destructive" : "font-semibold"],
                ] as const).map(([label, amount, tone]) => (
                  <span key={label} className="flex justify-between gap-2 tabular-nums sm:block sm:text-right">
                    <span className="text-xs text-muted-foreground sm:block">{t(label)}</span>
                    <span className={cn(tone)}>{formatTaka(amount, 2)}</span>
                  </span>
                )) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card className="gap-0 overflow-hidden p-0">
        <h2 className="border-b bg-muted/40 px-4 py-3 font-semibold">{t("officePayList")}</h2>
        {payments.length ? (
          <ul className="divide-y">
            {payments.map((row) => (
              <li key={row.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{row.property?.name ?? t("officePayOwnOffice")} · {t(utilityTypeLabels[row.expenseCategory ?? "OTHER"] ?? "utilityTypeOther")}</p>
                  <p className="text-xs text-muted-foreground">
                    {[formatDate(row.date, locale), paymentMethodLabel(t, row.method), row.type === "UTILITY_EXPENSE" ? t("officePayWhose_ours") : null, row.notes, row.recordedBy?.name].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <p className="text-sm font-semibold tabular-nums">{formatTaka(row.amount, 2)}</p>
                {admin ? <DeleteTransactionButton transactionId={row.id} /> : null}
              </li>
            ))}
          </ul>
        ) : <p className="px-4 py-8 text-center text-sm text-muted-foreground">{t("officePayEmpty", { month: monthLabel(month, locale) })}</p>}
      </Card>
    </div>
  );
}
