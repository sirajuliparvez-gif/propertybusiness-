import { Fragment } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { InvoiceHeader } from "@/components/invoice-header";
import { InvoicePrintButton } from "@/components/properties/invoice-print-button";
import { ReceivedRentReport } from "@/components/properties/received-rent-report";
import { ReportMonthSelect } from "@/components/properties/report-month-select";
import { ReportPrintMetadata } from "@/components/properties/report-print-metadata";
import { ReportCover } from "@/components/report-cover";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { dhakaNow } from "@/lib/dhaka-time";
import { formatDate, formatTaka, monthLabel } from "@/lib/format";
import { getMonthlyRentReport } from "@/lib/monthly-rent-report-data";
import { cn } from "@/lib/utils";

const cents = (values: number[]) => values.reduce((sum, value) => sum + Math.round(value * 100), 0) / 100;
const AMOUNTS = ["due", "collected", "adjusted", "remaining"] as const;

// The month's rent statement, laid out like an accounts report (same look as the owner report):
// numbered sections, plain ruled tables, a subtotal under each market, totals ruled off.
export default async function MonthlyRentReportPage({ searchParams }: {
  searchParams: Promise<{ month?: string }>;
}) {
  const { month: requestedMonth } = await searchParams;
  const [t, nav, locale, report] = await Promise.all([
    getTranslations("Properties"), getTranslations("Nav"), getLocale(), getMonthlyRentReport(requestedMonth),
  ]);
  const { rows, totals, month, months, received } = report;
  const name = monthLabel(month, locale);
  const generated = formatDate(new Date(), locale);
  const now = dhakaNow();
  const running = month === `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const markets = [...Map.groupBy(rows, (row) => row.propertyName)];
  const sum = (list: typeof rows) => Object.fromEntries(AMOUNTS.map((key) => [key, cents(list.map((row) => row[key]))])) as Record<(typeof AMOUNTS)[number], number>;
  const rate = totals.due > 0 ? Math.round(((totals.collected + totals.adjusted) / totals.due) * 100) : 0;

  let section = 0;
  const heading = (title: string) => (
    <h2 className="mb-2 break-after-avoid border-b-2 border-foreground pb-1 text-base font-bold">
      <span className="me-2 tabular-nums">{++section}.</span>{title}
    </h2>
  );
  const num = "whitespace-nowrap px-2 py-1.5 text-end tabular-nums";
  const money = (amount: number, tone?: string) => amount
    ? <span className={tone}>{formatTaka(amount)}</span>
    : <span className="text-muted-foreground">—</span>;
  const amountCells = (values: Record<(typeof AMOUNTS)[number], number>) => AMOUNTS.map((key) => (
    <td key={key} className={num}>{money(values[key], key === "remaining" && values[key] > 0 ? "text-destructive" : undefined)}</td>
  ));

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button variant="outline" render={<Link href={`/rent?month=${month}`} />} nativeButton={false}>
          <ArrowLeft className="size-4" />{t("rentCollectionTitle")}
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <ReportMonthSelect month={month} months={months} />
          <InvoicePrintButton />
        </div>
      </div>

      <article data-testid="invoice" className="monthly-rent-report space-y-6 rounded-lg border bg-card p-4 sm:p-8 print:space-y-5 print:rounded-none print:border-0 print:p-0">
        <ReportCover brand={nav("brand")} title={t("monthlyReportTitle")} period={name} contentsTitle={t("monthlyReportCoverContents")}
          contents={[t("monthlyReportSummary"), t("monthlyReportRentSection", { month: name }), t("monthlyReportReceivedTitle", { month: name })]}
          details={[
            { label: t("monthlyReportMonth"), value: name },
            { label: t("monthlyReportCoverTenants"), value: String(rows.length) },
            { label: t("monthlyReportCoverPrepared"), value: generated },
            ...(running ? [{ label: t("monthlyReportCoverStatus"), value: t("monthlyReportRunning") }] : []),
          ]} />
        <InvoiceHeader brand={nav("brand")} title={t("monthlyReportTitle")} subtitle={`${t("monthlyReportMonth")}: ${name}`}
          details={<div className="text-xs text-muted-foreground">
            <p>{t("monthlyReportGenerated", { date: generated, count: rows.length })}</p>
            <div className="hidden"><ReportPrintMetadata portrait cover initialDate={generated} locale={locale}
              dateLabel={t("monthlyReportPrintDate")} pageLabel={t("monthlyReportPage")}
              title={`${nav("brand")} · ${t("monthlyReportTitle")}`} month={name} /></div>
          </div>} />
        {running ? <p className="border-s-4 border-warning ps-3 text-sm">{t("monthlyReportRunning")}</p> : null}

        {/* The month's rent in four figures. */}
        <section className="break-inside-avoid">
          {heading(t("monthlyReportSummary"))}
          <dl className="grid grid-cols-2 border sm:grid-cols-4 print:grid-cols-4">
            {[
              { label: t("monthlyReportDue"), amount: totals.due },
              { label: t("monthlyReportCollected"), amount: totals.collected },
              { label: t("monthlyReportAdjusted"), amount: totals.adjusted },
              { label: t("monthlyReportRemaining"), amount: totals.remaining, tone: totals.remaining > 0 ? "text-destructive" : undefined },
            ].map((item, index) => (
              <div key={item.label} className={cn("px-3 py-2.5", index % 2 === 1 && "border-s", index > 1 && "border-t sm:border-t-0 print:border-t-0", index > 0 && "sm:border-s print:border-s")}>
                <dt className="text-xs text-muted-foreground">{item.label}</dt>
                <dd className={cn("text-xl font-bold tabular-nums", item.tone)}>{formatTaka(item.amount)}</dd>
                {index === 3 ? <dd className="text-xs text-muted-foreground">{t("monthlyReportRate", { rate })}</dd> : null}
              </div>
            ))}
          </dl>
        </section>

        {/* Every tenant's rent for the month, market by market. */}
        <section>
          {heading(t("monthlyReportRentSection", { month: name }))}
          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full min-w-[38rem] text-xs print:min-w-0">
              <caption className="sr-only">{t("monthlyReportTitle")} — {name}</caption>
              <colgroup>
                <col />
                {AMOUNTS.map((key) => <col key={key} className="w-[15%]" />)}
              </colgroup>
              <thead>
                <tr className="border-b border-foreground text-muted-foreground">
                  <th scope="col" className="py-1.5 text-start font-semibold">{t("receivedRentShopTenant")}</th>
                  {AMOUNTS.map((key) => (
                    <th key={key} scope="col" className="px-2 py-1.5 text-end font-semibold">
                      {t(`monthlyReport${key[0].toUpperCase()}${key.slice(1)}` as "monthlyReportDue")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-muted-foreground">{t("monthlyReportEmpty")}</td></tr>
                ) : markets.map(([market, list]) => (
                  <Fragment key={market}>
                    <tr className="break-after-avoid"><th scope="rowgroup" colSpan={5} className="pt-3 pb-1 text-start text-sm font-bold">{market}</th></tr>
                    {list.map((row) => (
                      <tr key={row.id} className="border-b border-border/70">
                        <th scope="row" className="py-1.5 pe-2 ps-3 text-start font-normal">
                          <span className="font-semibold">{row.unitLabel}</span> · {row.tenantName}
                        </th>
                        {amountCells(row)}
                      </tr>
                    ))}
                    {markets.length > 1 ? (
                      <tr className="border-b border-border font-semibold">
                        <th scope="row" className="py-1.5 ps-3 text-start">{t("marketSubtotal", { market })}</th>
                        {amountCells(sum(list))}
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-y-2 border-foreground text-sm font-bold">
                  <th scope="row" className="py-2 text-start">{t("total")}</th>
                  {amountCells(totals)}
                </tr>
              </tfoot>
            </table>
          </div>
          {totals.credit > 0 ? <p className="mt-2 text-xs">{t("monthlyReportCredit", { amount: formatTaka(totals.credit) })}</p> : null}
        </section>

        {/* What the money that came in this month paid for. */}
        <ReceivedRentReport shops={received} number={++section} title={t("monthlyReportReceivedTitle", { month: name })} />

        {/* Notes and signatures. */}
        <footer className="break-inside-avoid space-y-10 border-t pt-3">
          <div className="text-xs text-muted-foreground">
            <p className="font-semibold text-foreground">{t("monthlyReportNotes")}</p>
            <ol className="list-decimal space-y-0.5 ps-5">
              <li>{t("monthlyReportBasis")}</li>
              <li>{t("monthlyReportScope")}</li>
            </ol>
          </div>
          <div className="grid grid-cols-2 gap-16 pt-4 text-center text-xs sm:px-12">
            {[t("monthlyReportPreparedBy"), t("monthlyReportApprovedBy")].map((label) => (
              <p key={label} className="border-t border-foreground pt-1">{label}</p>
            ))}
          </div>
        </footer>
      </article>
    </div>
  );
}
