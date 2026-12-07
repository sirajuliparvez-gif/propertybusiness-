import { getLocale, getTranslations } from "next-intl/server";
import Image from "next/image";
import { ArrowLeft } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { InvoicePrintButton } from "@/components/properties/invoice-print-button";
import { ReportPrintMetadata } from "@/components/properties/report-print-metadata";
import styles from "@/components/properties/financial-report.module.css";
import { RentArrearsLedger } from "@/components/properties/rent-arrears-ledger";
import clean from "@/components/properties/rent-arrears.module.css";
import { getRentArrearsReport } from "@/lib/rent-arrears-report-data";
import { formatDate, formatTaka, monthLabel } from "@/lib/format";

export default async function RentArrearsPage({ searchParams }: {
  searchParams: Promise<{ from?: string; to?: string; property?: string; tenant?: string; show?: string; q?: string }>;
}) {
  const requested = await searchParams;
  const [report, t, p, nav, locale] = await Promise.all([
    getRentArrearsReport(requested), getTranslations("RentArrears"), getTranslations("Properties"), getTranslations("Nav"), getLocale(),
  ]);
  const period = `${monthLabel(report.from, locale)} – ${monthLabel(report.to, locale)}`;
  const generatedDate = formatDate(new Date(), locale);
  const columns = [t("month"), t("billed"), p("monthlyReportCollected"), p("monthlyReportAdjusted"), p("monthlyReportRemaining"), t("overdue")];
  const amounts = (totals: typeof report.totals) => [totals.due, totals.collected, totals.adjusted, totals.remaining, totals.overdue];
  const monthly = report.months.map((month) => ({ month, totals: report.rows.reduce((sum, tenant) => {
    const row = tenant.months.find((entry) => entry.month === month);
    if (row) for (const key of Object.keys(sum) as (keyof typeof sum)[]) sum[key] += row[key];
    return sum;
  }, { due: 0, collected: 0, adjusted: 0, settled: 0, remaining: 0, credit: 0, overdue: 0 }) }));
  const selectedProperty = report.properties.find((property) => property.id === report.property)?.name;
  const selectedTenant = report.tenantOptions.find((tenant) => tenant.id === report.tenant)?.name;
  const returnParams = new URLSearchParams({ from: report.from, to: report.to });
  if (report.property) returnParams.set("property", report.property);
  if (report.tenant) returnParams.set("tenant", report.tenant);
  if (report.query) returnParams.set("q", report.query);
  if (report.includeSettled) returnParams.set("show", "all");
  const filterClass = "h-10 w-full min-w-0 rounded-lg border bg-card px-3 text-sm";
  // Rent owed by tenants who have left, shown apart inside the total.
  const departedDue = report.rows.filter((row) => row.status !== "ACTIVE").reduce((sum, row) => sum + row.totals.remaining, 0);
  return <div className="flex min-w-0 flex-col gap-5">
    <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
      <Button variant="outline" render={<Link href="/rent" />} nativeButton={false}><ArrowLeft className="size-4" />{p("rentCollectionTitle")}</Button>
      <InvoicePrintButton />
    </div>
    <form key={returnParams.toString()} action={`/${locale}/rent/arrears`} method="get" className={`${clean.filters} grid gap-3 p-4 print:hidden`}>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <label className="min-w-0 space-y-1 text-xs font-medium">
          {t("searchTenant")}
          <input type="search" name="q" defaultValue={report.query} maxLength={120} placeholder={t("searchTenant")} className={filterClass} />
        </label>
        <label className="min-w-0 space-y-1 text-xs font-medium">{t("property")}<select aria-label={t("property")} name="property" defaultValue={report.property} className={filterClass}>
          <option value="">{t("allProperties")}</option>{report.properties.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}
        </select></label>
        <div className="flex flex-wrap items-end gap-2">
          <Button type="submit" className="h-10">{t("apply")}</Button>
          <Button variant="outline" className="h-10" render={<Link href="/rent/arrears" />} nativeButton={false}>{t("clearFilters")}</Button>
        </div>
      </div>
      <details className="border-t pt-2">
        <summary className="cursor-pointer text-sm text-muted-foreground">{t("moreFilters")} · {period}</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="min-w-0 space-y-1 text-xs font-medium">{t("from")}<input aria-label={t("from")} type="month" name="from" required defaultValue={report.from} min={report.earliest} max={report.lastMonth} className={filterClass} /></label>
          <label className="min-w-0 space-y-1 text-xs font-medium">{t("to")}<input aria-label={t("to")} type="month" name="to" required defaultValue={report.to} min={report.earliest} max={report.lastMonth} className={filterClass} /></label>
          <label className="min-w-0 space-y-1 text-xs font-medium">{p("tenantName")}<select aria-label={p("tenantName")} name="tenant" defaultValue={report.tenant} className={filterClass}>
            <option value="">{t("allTenants")}</option>{report.tenantOptions.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name} · {tenant.unit} · {tenant.propertyName}</option>)}
          </select></label>
          <label className="min-w-0 space-y-1 text-xs font-medium">{t("show")}<select aria-label={t("show")} name="show" defaultValue={report.includeSettled ? "all" : "owing"} className={filterClass}>
            <option value="owing">{t("owingOnly")}</option><option value="all">{t("includeSettled")}</option>
          </select></label>
        </div>
      </details>
    </form>
    <article data-testid="invoice" className={`${styles.report} ${styles.arrearsPrint}`}>
      <header className={clean.header}>
        <div><div className={clean.brandRow}><Image src="/logo.jpg" alt="" width={36} height={36} unoptimized /><p className={clean.brand}>{nav("brand")}</p></div><h1>{t("title")}</h1><p className={clean.period}>{period} · {selectedProperty ?? t("allProperties")}{selectedTenant ? ` · ${selectedTenant}` : ""}{report.query ? ` · ${report.query}` : ""}</p></div>
        <div className={clean.metadata}><ReportPrintMetadata pageName="rentArrearsReport" initialDate={generatedDate} locale={locale} dateLabel={p("monthlyReportPrintDate")} pageLabel={p("monthlyReportPage")} title={`${nav("brand")} · ${t("title")}`} month={period} /></div>
      </header>
      <div className={clean.printBrand}><Image src="/logo.jpg" alt="" width={48} height={48} unoptimized /><div><strong>{nav("brand")}</strong><h1>{t("title")}</h1><p>{period}{selectedProperty ? ` · ${selectedProperty}` : ""}{selectedTenant ? ` · ${selectedTenant}` : ""}{report.query ? ` · ${report.query}` : ""}</p></div></div>
      <dl className={clean.overview}>
        <div><dt>{t("totalOutstanding")}</dt><dd className={clean.mainBalance}>{formatTaka(report.totals.remaining)}</dd></div>
        <div><dt>{t("overdue")}</dt><dd>{formatTaka(report.totals.overdue)}</dd></div>
        {departedDue > 0 && <div><dt>{t("departedDue")}</dt><dd>{formatTaka(departedDue)}</dd></div>}
        <div className={clean.count}><dt className="sr-only">{t("show")}</dt><dd>{t("tenantCount", { count: report.owingTenants })}{report.includeSettled ? ` · ${t("includeSettled")}` : ""}</dd></div>
      </dl>
      <div className={clean.printNotes}>
        <p>{t("scope")}</p><p>{t("cutover")}</p>
        {report.totals.credit > 0 && <p>{p("monthlyReportCredit", { amount: formatTaka(report.totals.credit) })}</p>}
        <div className={clean.printSignatures}><span>{p("monthlyReportPreparedBy")}: __________________</span><span>{p("monthlyReportApprovedBy")}: __________________</span></div>
      </div>
      <RentArrearsLedger heldDeposits={report.heldDeposits} key={`${report.from}-${report.to}-${report.property}-${report.tenant}-${report.includeSettled}-${report.query}`} tenants={report.rows} monthLabels={Object.fromEntries(report.months.map((month) => [month, monthLabel(month, locale)]))} billMonth={report.currentMonth} selectedTenant={report.tenant} arrearsPeriod={{ from: report.from, to: report.to }} returnTo={`/rent/arrears?${returnParams}`} />
      <details className={`${clean.notes} print:hidden`}><summary>{t("monthlySummary")}</summary>
      <div className={styles.tableWrap}><table className={styles.table}>
        <caption className="sr-only">{t("monthlySummary")}</caption>
        <thead><tr>{columns.map((column, index) => <th key={column} scope="col" className={index ? "text-right" : "text-left"}>{column}</th>)}</tr></thead>
        <tbody>{monthly.map(({ month, totals }) => <tr key={month} className={styles.tenant}><th scope="row" className="text-left">{monthLabel(month, locale)}</th>{amounts(totals).map((amount, index) => <td key={index} className={`${styles.number} ${index >= 3 && amount > 0 ? styles.remaining : ""}`}>{formatTaka(amount)}</td>)}</tr>)}</tbody>
        <tfoot><tr className={styles.total}><th scope="row" className="text-left">{p("total")}</th>{amounts(report.totals).map((amount, index) => <td key={index} className={styles.number}>{formatTaka(amount)}</td>)}</tr></tfoot>
      </table></div>
      </details>
      <details className={`${clean.notes} print:hidden`}><summary>{t("calculationNotes")}</summary><p>{t("basis")}</p><p>{t("cutover")}</p><p>{t("overdueNote")}</p></details>
      <footer className={`${styles.footer} ${clean.reportFooter}`}>
        {report.totals.credit > 0 && <p className={styles.scope}>{p("monthlyReportCredit", { amount: formatTaka(report.totals.credit) })}</p>}
        <p className={styles.scope}>{t("scope")}</p><p className="hidden print:block">{t("cutover")}</p>
        <div className={styles.signatures}><p>{p("monthlyReportPreparedBy")}</p><p>{p("monthlyReportApprovedBy")}</p></div>
      </footer>
    </article>
  </div>;
}
