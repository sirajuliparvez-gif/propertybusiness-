import type { ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { InvoiceHeader } from "@/components/invoice-header";
import { InvoicePrintButton } from "@/components/properties/invoice-print-button";
import { ReportPrintMetadata } from "@/components/properties/report-print-metadata";
import { ReportCover } from "@/components/report-cover";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { formatDate, formatTaka, monthLabel, shortMonthLabel } from "@/lib/format";
import { ownerMarketLines } from "@/lib/owner-market-table";
import { transactionLabel } from "@/lib/transaction-type-labels";
import { OWNER_EXPENSE_KEYS, OWNER_INCOME_KEYS, OWNER_OUTSIDE_KEYS } from "@/lib/owner-report";
import { getOwnerReport } from "@/lib/owner-report-data";
import { cn } from "@/lib/utils";

const TOP_OWING = 10;

const cents = (...amounts: number[]) => amounts.reduce((sum, amount) => sum + Math.round(amount * 100), 0) / 100;
const CAME_IN = ["current", "earlier", "advance", "bills", "received"] as const;

// The owner's monthly statement, laid out like an accounts report: numbered sections, plain ruled
// tables, figures right-aligned, totals ruled off. Colour only marks the net and money owed.
export default async function OwnerReportPage({ searchParams }: { searchParams: Promise<{ month?: string; view?: string }> }) {
  // The business's own figures: for the owner (admin) only.
  await requireAdmin();
  const { month, view } = await searchParams;
  const detail = view === "detail";
  const [report, t, tp, nav, locale] = await Promise.all([getOwnerReport(month), getTranslations("OwnerReport"), getTranslations("Properties"), getTranslations("Nav"), getLocale()]);
  const name = monthLabel(report.month, locale);
  const won = report.profit >= 0;
  const change = report.previousProfit === null ? null : cents(report.profit, -report.previousProfit);
  const income = OWNER_INCOME_KEYS.filter((key) => report.income[key] !== 0).map((key) => ({ label: t(`in_${key}`), amount: report.income[key] }));
  const expense = OWNER_EXPENSE_KEYS.filter((key) => report.expense[key] !== 0).map((key) => ({ label: t(`ex_${key}`), amount: report.expense[key] }));
  const outside = OWNER_OUTSIDE_KEYS.filter((key) => report.outside[key] !== 0).map((key) => ({ label: t(`out_${key}`), amount: report.outside[key] }));
  const raised = report.rent.due > 0 ? Math.round((report.rent.settled / report.rent.due) * 100) : 0;
  const owingActive = report.topOwing.reduce((sum, owing) => sum + owing.amount, 0);
  const owingFormer = cents(report.outstanding.rent, -owingActive);
  const cash = {
    current: cents(...report.receivedRent.map((shop) => shop.current)),
    earlier: cents(...report.receivedRent.map((shop) => shop.earlier)),
    advance: cents(...report.receivedRent.map((shop) => shop.advance)),
    bills: cents(...report.receivedRent.map((shop) => shop.bills)),
    total: cents(...report.receivedRent.map((shop) => shop.total)),
  };
  const receivable = cents(report.outstanding.rent, report.outstanding.utility);
  // "অক্টো, নভে 2026": short months, the year written once per year.
  const months = (keys: string[]) => [...Map.groupBy(keys, (key) => key.slice(0, 4))]
    .map(([year, list]) => `${list.map((key) => shortMonthLabel(key, locale)).join(", ")} ${year}`).join("; ");
  const billNames: Record<string, string> = {
    ELECTRICITY: t("bill_ELECTRICITY"), WATER: t("bill_WATER"), GAS: t("bill_GAS"), SERVICE_TAX: t("bill_SERVICE_TAX"),
    SECURITY: t("bill_SECURITY"), WASTE: t("bill_WASTE"), OTHER: t("bill_OTHER"),
  };
  const generated = formatDate(new Date(), locale);
  // The sections below, in order: the cover lists them.
  const contents = [
    t("s_summary"), t("s_statement"), t("s_rent"), t("s_balances"), t("markets"),
    ...(detail ? [t("s_marketDetail"), t("trend"), t("topOwing"), t("outsideTitle")] : []),
  ];

  // Section numbers follow what is shown, so the short report reads 1, 2, 3… too.
  let section = 0;
  const heading = (title: string) => (
    <h2 className="mb-2 break-after-avoid border-b-2 border-foreground pb-1 text-base font-bold">
      <span className="me-2 tabular-nums">{++section}.</span>{title}
    </h2>
  );

  const num = "whitespace-nowrap px-2 py-1.5 text-end tabular-nums";
  const row = "border-b border-border/70";
  const totalRow = "border-t border-foreground font-semibold";
  const small = "block whitespace-normal text-xs font-normal text-muted-foreground";
  const amountOrDash = (amount: number) => (amount ? formatTaka(amount) : <span className="text-muted-foreground">—</span>);
  const subHead = (text: string) => <h3 className="mb-1 text-sm font-semibold">{text}</h3>;

  // A list of amounts ending in a ruled total, as on an accounts statement.
  const statement = (lines: { label: ReactNode; amount: number }[], totalLabel: string, total: number, empty: string, share?: number) => (
    lines.length ? (
      <table className="w-full text-sm">
        <tbody>
          {lines.map((line, index) => (
            <tr key={index} className={row}>
              <th scope="row" className="py-1.5 ps-3 text-start font-normal">{line.label}</th>
              {share ? <td className="px-2 py-1.5 text-end text-xs text-muted-foreground tabular-nums">{Math.round((line.amount / share) * 100)}%</td> : null}
              <td className={num}>{formatTaka(line.amount)}</td>
            </tr>
          ))}
          <tr className={totalRow}>
            <th scope="row" className="py-1.5 text-start">{totalLabel}</th>
            {share ? <td /> : null}
            <td className={num}>{formatTaka(total)}</td>
          </tr>
        </tbody>
      </table>
    ) : <p className="py-1.5 text-sm text-muted-foreground">{empty}</p>
  );

  const query = (next: "short" | "detail") => `/owner-report?month=${report.month}${next === "detail" ? "&view=detail" : ""}`;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="flex flex-col gap-3 print:hidden">
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1.5">
            {(["short", "detail"] as const).map((key) => (
              <Button key={key} variant={(key === "detail") === detail ? "default" : "outline"} nativeButton={false}
                render={<Link href={query(key)} aria-current={(key === "detail") === detail ? "page" : undefined} />}>
                {t(key)}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <form className="flex items-center gap-1.5">
              {detail ? <input type="hidden" name="view" value="detail" /> : null}
              <select key={report.month} name="month" defaultValue={report.month} aria-label={t("month")}
                className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                {report.monthOptions.map((option) => <option key={option} value={option}>{monthLabel(option, locale)}</option>)}
              </select>
              <Button type="submit" variant="outline">{t("show")}</Button>
            </form>
            <InvoicePrintButton />
          </div>
        </div>
      </div>

      <article data-testid="owner-report" className="owner-report space-y-6 rounded-lg border bg-card p-4 sm:p-8 print:space-y-5 print:rounded-none print:border-0 print:p-0">
        <ReportCover brand={nav("brand")} title={t("docTitle")} period={name} contentsTitle={t("coverContents")} contents={contents}
          note={t("coverNote")} details={[
            { label: t("reportMonth"), value: name },
            { label: t("coverKind"), value: t(detail ? "detail" : "short") },
            { label: t("preparedOn"), value: generated },
            ...(report.isCurrentMonth ? [{ label: t("coverStatus"), value: t("running") }] : []),
          ]} />
        <InvoiceHeader brand={nav("brand")} title={t("docTitle")} subtitle={`${t("reportMonth")}: ${name}`}
          details={<div className="text-xs text-muted-foreground">
            <p>{t("preparedOn")}: {generated}</p>
            <div className="hidden"><ReportPrintMetadata portrait cover pageName="ownerReport" initialDate={generated} locale={locale}
              dateLabel={t("printDate")} pageLabel={t("page")} title={`${nav("brand")} · ${t("docTitle")}`} month={name} /></div>
          </div>}>
          <p className="text-sm text-muted-foreground">{t(detail ? "detail" : "short")}</p>
        </InvoiceHeader>
        {report.isCurrentMonth ? <p className="border-s-4 border-warning ps-3 text-sm">{t("running")}</p> : null}

        {/* The figures the owner looks for first. */}
        <section className="break-inside-avoid">
          {heading(t("s_summary"))}
          <dl className="grid grid-cols-2 border sm:grid-cols-4 print:grid-cols-4">
            {[
              { label: t("income"), value: formatTaka(report.incomeTotal) },
              { label: t("expense"), value: formatTaka(report.expenseTotal) },
              { label: t(won ? "net" : "deficit"), value: formatTaka(Math.abs(report.profit)), tone: won ? "text-success" : "text-destructive",
                note: change === null ? null : change === 0 ? t("same") : t(change > 0 ? "better" : "worse", { amount: formatTaka(Math.abs(change)) }) },
              { label: t("collectionRate", { month: name }), value: `${raised}%`,
                note: t("rentOf", { settled: formatTaka(report.rent.settled), due: formatTaka(report.rent.due) }) },
            ].map((item, index) => (
              <div key={item.label} className={cn("px-3 py-2.5", index % 2 === 1 && "border-s", index > 1 && "border-t sm:border-t-0 print:border-t-0", index > 0 && "sm:border-s print:border-s")}>
                <dt className="text-xs text-muted-foreground">{item.label}</dt>
                <dd className={cn("text-xl font-bold tabular-nums", item.tone)}>{item.value}</dd>
                {item.note ? <dd className="text-xs text-muted-foreground tabular-nums">{item.note}</dd> : null}
              </div>
            ))}
          </dl>
        </section>

        {/* Income statement: what was earned, what was spent, what is left. */}
        <section className="break-inside-avoid">
          {heading(t("s_statement"))}
          <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 print:grid-cols-2">
            <div>
              {subHead(t("incomeHead"))}
              {statement(income, t("income"), report.incomeTotal, t("nothingIn"), detail ? report.incomeTotal : undefined)}
            </div>
            <div>
              {subHead(t("expenseHead"))}
              {statement(expense, t("expense"), report.expenseTotal, t("nothingOut"), detail ? report.expenseTotal : undefined)}
            </div>
          </div>
          <table className="mt-3 w-full text-sm">
            <tbody>
              <tr className="border-b-4 border-double border-foreground">
                <th scope="row" className="py-2 text-start text-base font-bold">
                  {t(won ? "net" : "deficit")} <span className="text-sm font-normal text-muted-foreground">({t("income")} − {t("expense")})</span>
                </th>
                <td className={cn(num, "py-2 text-base font-bold", won ? "text-success" : "text-destructive")}>{formatTaka(report.profit)}</td>
              </tr>
            </tbody>
          </table>
          {report.outside.withdrawal ? (
            <p className="mt-2 text-sm">
              {t("taken")}: <span className="font-semibold tabular-nums">{formatTaka(report.outside.withdrawal)}</span>
              <span className="text-muted-foreground"> — {t("takenNote")}</span>
            </p>
          ) : null}
        </section>

        {/* Rent: the month's rent against what was collected, and what the money that came in paid for. */}
        <section className="break-inside-avoid">
          {heading(t("s_rent"))}
          <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 print:grid-cols-2">
            <div>
              {subHead(t("rentOfMonth", { month: name }))}
              <table className="w-full text-sm">
                <tbody>
                  <tr className={row}><th scope="row" className="py-1.5 ps-3 text-start font-normal">{t("rentDueLine")}</th><td className={num}>{formatTaka(report.rent.due)}</td></tr>
                  <tr className={row}><th scope="row" className="py-1.5 ps-3 text-start font-normal">{t("rentSettledLine")}</th><td className={num}>{formatTaka(report.rent.settled)}</td></tr>
                  <tr className={totalRow}>
                    <th scope="row" className="py-1.5 text-start">{t("rentLeftLine")}</th>
                    <td className={cn(num, report.rent.remaining > 0 && "text-destructive")}>{formatTaka(report.rent.remaining)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div>
              {subHead(t("cashIn", { month: name }))}
              {statement([
                { label: t("cashCurrent"), amount: cash.current },
                { label: t("cashEarlier"), amount: cash.earlier },
                { label: t("cashAdvance"), amount: cash.advance },
                { label: <>{t("cashBills")} <span className="text-xs text-muted-foreground">({t("notIncome")})</span></>, amount: cash.bills },
              ].filter((line) => line.amount !== 0), t("cashTotal"), cash.total, t("nothingCameIn"))}
            </div>
          </div>
        </section>

        {/* Money to get and money to pay, side by side. */}
        <section className="break-inside-avoid">
          {heading(t("s_balances"))}
          <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 print:grid-cols-2">
            <div>
              {subHead(t("receivable"))}
              {statement([
                { label: t("pastDue"), amount: report.outstanding.rent },
                { label: t("utilityDue"), amount: report.outstanding.utility },
              ].filter((line) => line.amount !== 0), t("total"), receivable, t("nobodyOwes"))}
            </div>
            <div>
              {subHead(t("payable", { month: name }))}
              {statement([
                ...report.unpaidCosts.landlordRent.map((line) => ({
                  label: <>{t("ex_landlordRent")} <span className="text-muted-foreground">· {line.propertyName}{line.forMonth ? ` · ${t("expenseFor", { month: monthLabel(line.forMonth, locale) })}` : ""}</span></>, amount: line.amount,
                })),
                { label: t("ex_salary"), amount: report.unpaidCosts.salary },
                { label: t("ex_bills"), amount: report.unpaidCosts.bills },
              ].filter((line) => line.amount !== 0), t("total"), report.unpaidCosts.total, t("nothingPayable"))}
              {report.unpaidCosts.total > 0 ? <p className="mt-1 text-xs text-muted-foreground">{t("unpaidNote")}</p> : null}
            </div>
          </div>
        </section>

        {/* Each market's share of the month. */}
        <section className="break-inside-avoid">
          {heading(t("markets"))}
          {report.markets.length ? (
            <table className="w-full text-sm">
              <thead><tr className="border-b border-foreground text-xs text-muted-foreground">
                <th scope="col" className="py-1.5 text-start font-semibold">{t("market")}</th>
                <th scope="col" className="px-2 py-1.5 text-end font-semibold">{t("income")}</th>
                <th scope="col" className="px-2 py-1.5 text-end font-semibold">{t("expense")}</th>
                <th scope="col" className="px-2 py-1.5 text-end font-semibold">{t("net")}</th>
              </tr></thead>
              <tbody>
                {report.markets.map((market) => (
                  <tr key={market.id ?? "office"} className={row}>
                    <th scope="row" className="py-1.5 text-start font-normal">{market.name ?? t("office")}</th>
                    <td className={num}>{formatTaka(market.income)}</td>
                    <td className={num}>{formatTaka(market.expense)}</td>
                    <td className={cn(num, "font-semibold", market.profit < 0 && "text-destructive")}>{formatTaka(market.profit)}</td>
                  </tr>
                ))}
                <tr className={totalRow}>
                  <th scope="row" className="py-1.5 text-start">{t("total")}</th>
                  <td className={num}>{formatTaka(report.incomeTotal)}</td>
                  <td className={num}>{formatTaka(report.expenseTotal)}</td>
                  <td className={cn(num, "font-bold", !won && "text-destructive")}>{formatTaka(report.profit)}</td>
                </tr>
              </tbody>
            </table>
          ) : <p className="text-sm text-muted-foreground">{t("nothingIn")}</p>}
        </section>

        {detail ? (
          <>
            {/* Each market in full: one table of shops, then the market's own small statement. */}
            <section>
              {heading(t("s_marketDetail"))}
              <p className="mb-3 text-xs text-muted-foreground">{t("tableNote")}</p>
              <div className="space-y-6">
                {report.marketDetails.map((market) => {
                  const table = ownerMarketLines(market.shops, report.receivedRent.filter((shop) => shop.propertyId === market.id));
                  return (
                    <div key={market.id ?? "office"}>
                      <h3 className="flex break-after-avoid items-baseline justify-between gap-2 border-b border-foreground pb-1 text-sm font-bold">
                        <span>{market.name ?? t("office")}</span>
                        <span className={cn("tabular-nums", market.profit < 0 && "text-destructive")}>
                          {t(market.profit < 0 ? "deficit" : "net")}: {formatTaka(Math.abs(market.profit))}
                        </span>
                      </h3>
                      {table.lines.length ? (
                        <div className="overflow-x-auto print:overflow-visible">
                          <table className="owner-market-table w-full min-w-[44rem] text-xs print:min-w-0">
                            <colgroup>
                              <col />
                              {CAME_IN.map((key) => <col key={key} className="w-[11%]" />)}
                              <col className="w-[15%]" />
                            </colgroup>
                            <thead>
                              <tr className="border-b text-muted-foreground">
                                <th scope="col" rowSpan={2} className="py-1 text-start align-bottom font-semibold">{t("col_shop")}</th>
                                <th scope="colgroup" colSpan={5} className="border-b px-2 py-1 text-center font-semibold">{t("col_cameIn", { month: name })}</th>
                                <th scope="col" rowSpan={2} className="px-2 py-1 text-end align-bottom font-semibold">{t("col_owed")}</th>
                              </tr>
                              <tr className="border-b border-foreground text-muted-foreground">
                                {CAME_IN.map((key) => <th key={key} scope="col" className="px-2 py-1 text-end font-semibold">{t(`col_${key}`)}</th>)}
                              </tr>
                            </thead>
                            <tbody>
                              {table.lines.map((line) => (
                                <tr key={line.key} className={cn(row, "break-inside-avoid")}>
                                  <th scope="row" className="py-1.5 pe-2 text-start align-top font-normal">
                                    <span className="font-semibold">{line.unit}</span> · {line.tenant}
                                    {line.left ? <span className="text-muted-foreground"> ({t("left")})</span> : null}
                                  </th>
                                  <td className={cn(num, "align-top")}>{amountOrDash(line.current)}</td>
                                  <td className={cn(num, "align-top")}>
                                    {amountOrDash(line.earlier)}
                                    {line.earlier ? <span className={small}>{months(line.earlierMonths)}</span> : null}
                                  </td>
                                  <td className={cn(num, "align-top")}>
                                    {amountOrDash(line.advance)}
                                    {line.advance ? <span className={small}>{months(line.advanceMonths)}</span> : null}
                                  </td>
                                  <td className={cn(num, "align-top")}>
                                    {amountOrDash(line.bills)}
                                    {line.bills ? <span className={small}>{line.billTypes.map((type) => billNames[type] ?? type).join(", ")}</span> : null}
                                  </td>
                                  <td className={cn(num, "align-top font-semibold")}>{amountOrDash(line.received)}</td>
                                  <td className={cn(num, "align-top", line.owed > 0 && "font-semibold text-destructive")}>
                                    {amountOrDash(line.owed)}
                                    {(() => {
                                      // What the amount owed is made of, one part a line; one part alone needs only its name.
                                      const parts = ([[t("owedRentPart"), line.owedRent], [t("owedOlderPart"), line.owedOlder], [t("owedBillPart"), line.owedBills]] as const)
                                        .filter(([, amount]) => amount > 0);
                                      return parts.length > 1
                                        ? parts.map(([label, amount]) => <span key={label} className={cn(small, "whitespace-nowrap")}>{label} {formatTaka(amount)}</span>)
                                        : parts.length === 1 && parts[0][1] !== line.owedRent ? <span className={small}>{parts[0][0]}</span> : null;
                                    })()}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot>
                              <tr className={totalRow}>
                                <th scope="row" className="py-1.5 text-start">{t("total")}</th>
                                {CAME_IN.map((key) => <td key={key} className={num}>{amountOrDash(table.totals[key])}</td>)}
                                <td className={cn(num, table.totals.owed > 0 && "text-destructive")}>{amountOrDash(table.totals.owed)}</td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      ) : null}
                      {table.vacant.length ? <p className="mt-1 text-xs text-muted-foreground">{t("vacantShops", { list: table.vacant.join(", ") })}</p> : null}

                      <table className="ms-auto mt-2 w-full text-xs sm:w-2/3 print:w-2/3">
                        <tbody>
                          <tr className={row}>
                            <th scope="row" className="py-1 text-start font-normal">{t("marketIncome")}</th>
                            <td className={num}>{formatTaka(market.income)}</td>
                          </tr>
                          {market.otherIncome > 0 ? (
                            <tr className={row}>
                              <th scope="row" className="py-1 ps-3 text-start font-normal text-muted-foreground">{t("otherIncome")}</th>
                              <td className={num}>{formatTaka(market.otherIncome)}</td>
                            </tr>
                          ) : null}
                          {market.expenses.map((line, index) => (
                            <tr key={index} className={row}>
                              <th scope="row" className="py-1 ps-3 text-start font-normal">
                                {t("less")} {line.category ? transactionLabel(tp, { type: line.type, expenseCategory: line.category }) : t(`ex_${line.key}`)}
                                {line.forMonth ? <> · {t("expenseFor", { month: monthLabel(line.forMonth, locale) })}</> : null}
                                <span className="text-muted-foreground"> · {formatDate(line.date, locale)}{line.detail ? ` · ${line.detail}` : ""}</span>
                              </th>
                              <td className={num}>({formatTaka(line.amount)})</td>
                            </tr>
                          ))}
                          <tr className={totalRow}>
                            <th scope="row" className="py-1 text-start">{t(market.profit < 0 ? "deficit" : "net")}</th>
                            <td className={cn(num, "font-bold", market.profit < 0 && "text-destructive")}>{formatTaka(market.profit)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* The last six months, as figures. */}
            <section className="break-inside-avoid">
              {heading(t("trend"))}
              <table className="w-full text-sm">
                <thead><tr className="border-b border-foreground text-xs text-muted-foreground">
                  <th scope="col" className="py-1.5 text-start font-semibold">{t("month")}</th>
                  <th scope="col" className="px-2 py-1.5 text-end font-semibold">{t("income")}</th>
                  <th scope="col" className="px-2 py-1.5 text-end font-semibold">{t("expense")}</th>
                  <th scope="col" className="px-2 py-1.5 text-end font-semibold">{t("net")}</th>
                </tr></thead>
                <tbody>
                  {report.trend.map((point) => (
                    <tr key={point.month} className={cn(row, point.month === report.month && "font-semibold")}>
                      <th scope="row" className="py-1.5 text-start font-normal">{monthLabel(point.month, locale)}</th>
                      <td className={num}>{formatTaka(point.income)}</td>
                      <td className={num}>{formatTaka(point.expense)}</td>
                      <td className={cn(num, point.profit < 0 && "text-destructive")}>{formatTaka(point.profit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* Who owes the most. */}
            <section className="break-inside-avoid">
              {heading(t("topOwing"))}
              {report.topOwing.length ? (
                <table className="w-full text-sm">
                  <thead><tr className="border-b border-foreground text-xs text-muted-foreground">
                    <th scope="col" className="py-1.5 text-start font-semibold">{t("tenant")}</th>
                    <th scope="col" className="px-2 py-1.5 text-start font-semibold">{t("market")} · {t("shop")}</th>
                    <th scope="col" className="px-2 py-1.5 text-end font-semibold">{t("owedAmount")}</th>
                  </tr></thead>
                  <tbody>
                    {report.topOwing.slice(0, TOP_OWING).map((owing) => (
                      <tr key={`${owing.name}-${owing.property}`} className={row}>
                        <th scope="row" className="py-1.5 text-start font-normal">{owing.name}</th>
                        <td className="px-2 py-1.5 text-muted-foreground">{owing.property} · {owing.units.join(", ")}</td>
                        <td className={cn(num, "font-semibold text-destructive")}>{formatTaka(owing.amount)}</td>
                      </tr>
                    ))}
                    {report.topOwing.length > TOP_OWING ? (
                      <tr className={row}><td colSpan={3} className="py-1.5 text-xs text-muted-foreground">{t("moreOwing", { count: report.topOwing.length - TOP_OWING })}</td></tr>
                    ) : null}
                    {owingFormer > 0 ? (
                      <tr className={row}>
                        <th scope="row" colSpan={2} className="py-1.5 text-start font-normal">{t("formerOwing")}</th>
                        <td className={num}>{formatTaka(owingFormer)}</td>
                      </tr>
                    ) : null}
                    <tr className={totalRow}>
                      <th scope="row" colSpan={2} className="py-1.5 text-start">{t("pastDue")}</th>
                      <td className={num}>{formatTaka(report.outstanding.rent)}</td>
                    </tr>
                  </tbody>
                </table>
              ) : <p className="text-sm text-muted-foreground">{t("nobodyOwes")}</p>}
            </section>

            {/* Money that moved but is neither earned nor spent. */}
            <section className="break-inside-avoid">
              {heading(t("outsideTitle"))}
              {outside.length ? (
                <table className="w-full text-sm">
                  <tbody>
                    {outside.map((line) => (
                      <tr key={line.label} className={row}>
                        <th scope="row" className="py-1.5 text-start font-normal">{line.label}</th>
                        <td className={num}>{formatTaka(line.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="text-sm text-muted-foreground">{t("nothingOutside")}</p>}
            </section>
          </>
        ) : null}

        {/* Notes and signatures, as on any statement that is handed over. */}
        <footer className="break-inside-avoid space-y-10 border-t pt-3">
          <div className="text-xs text-muted-foreground">
            <p className="font-semibold text-foreground">{t("notes")}</p>
            <ol className="list-decimal space-y-0.5 ps-5">
              <li>{t("basis")}</li>
              <li>{t("noteBills")}</li>
              <li>{t("noteToday")}</li>
            </ol>
          </div>
          <div className="grid grid-cols-3 gap-6 pt-4 text-center text-xs">
            {[t("preparedBy"), t("checkedBy"), t("ownerSign")].map((label) => (
              <p key={label} className="border-t border-foreground pt-1">{label}</p>
            ))}
          </div>
        </footer>
      </article>
    </div>
  );
}
