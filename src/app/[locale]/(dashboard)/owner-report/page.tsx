import type { ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/page-header";
import { InvoicePrintButton } from "@/components/properties/invoice-print-button";
import { RentMonthGrid } from "@/components/properties/rent-month-grid";
import { ReportMonthSelect } from "@/components/properties/report-month-select";
import { ReportPrintMetadata } from "@/components/properties/report-print-metadata";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { monthLabel } from "@/lib/format";
import { roundToTotal } from "@/lib/owner-month-report";
import { getOwnerMonthReport } from "@/lib/owner-month-report-data";
import { reportAmount, reportDate, reportDigits, reportMonthName } from "@/lib/report-format";
import { cn } from "@/lib/utils";

const row = "border-b border-border";
const label = "py-2 text-start font-normal print:py-[1.4mm]";
const figure = "py-2 ps-3 text-end whitespace-nowrap tabular-nums print:py-[1.4mm]";

function Title({ text, note }: { text: string; note: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 border-b-2 border-primary pb-2 text-primary print:pb-[2.5mm]">
      <h2 className="text-2xl leading-tight font-bold print:text-[21pt]">{text}</h2>
      <p className="print:text-[12pt]">{note}</p>
    </div>
  );
}

// One answer: what it is, how much, and the few lines it is made of.
function Answer({ title, amount, tone, small, children }: { title: string; amount?: string; tone?: string; small?: boolean; children?: ReactNode }) {
  return (
    <section className={cn("break-inside-avoid", small ? "mt-5 print:mt-[4mm]" : "mt-8 print:mt-[7.5mm]")}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-foreground pb-1">
        <h3 className={cn("font-bold", small ? "text-lg print:text-[14pt]" : "text-xl print:text-[16pt]")}>{title}</h3>
        {amount ? <p className={cn("ms-auto font-bold whitespace-nowrap tabular-nums", small ? "text-lg print:text-[14pt]" : "text-2xl print:text-[18pt]", tone)}>{amount}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Lines({ rows, small }: { rows: { key: string; name: string; amount: string }[]; small?: boolean }) {
  return (
    <table className={cn("w-full", small ? "text-base print:text-[11.5pt] [&_:is(td,th)]:print:py-[0.7mm]" : "text-lg print:text-[14pt]")}>
      <tbody>
        {rows.map((line) => <tr key={line.key} className={row}><th scope="row" className={label}>{line.name}</th><td className={figure}>{line.amount}</td></tr>)}
      </tbody>
    </table>
  );
}

// The owner's month: the first page answers four questions, then who owes rent for which month,
// and at the very end all the money that moved.
export default async function OwnerReportPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  // The business's own figures: for the owner (admin) only.
  await requireAdmin();
  const { month: requested } = await searchParams;
  const [report, t, nav, locale] = await Promise.all([
    getOwnerMonthReport(requested), getTranslations("OwnerReport"), getTranslations("Nav"), getLocale(),
  ]);
  const { month, isCurrentMonth, result, owing, toGet, toPay, cash } = report;
  const period = reportDigits(monthLabel(month, locale), locale);
  const monthName = reportMonthName(month, locale);
  const today = reportDate(new Date(), locale);
  const money = (amount: number) => reportAmount(amount, locale);
  const taka = (amount: number) => t("taka", { amount: money(amount) });
  // Whole taka on this page; the lines still add up to the figure above them.
  const lines = (parts: { key: string; name: string; amount: number }[]) => {
    const rounded = roundToTotal(parts.map((part) => part.amount));
    return parts.map((part, index) => ({ ...part, amount: money(rounded[index]) })).filter((_, index) => parts[index].amount !== 0);
  };

  const profit = Math.round(result.profit);
  const outcome = profit < 0 ? "loss" : profit > 0 ? "profit" : "even";
  const marketProfits = roundToTotal(result.markets.map((market) => market.profit));
  const cashChange = Math.round(cash.change);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="print:hidden">
        <PageHeader title={t("title")} month={<ReportMonthSelect month={month} months={report.months} basePath="/owner-report" />} actions={<>
          <Button variant="outline" render={<Link href={`/reports/rent-months?month=${month}`} />} nativeButton={false}>{t("rentMonthsLink")}</Button>
          <InvoicePrintButton />
        </>} />
      </div>

      <article data-testid="owner-report" className="owner-report rounded-xl border bg-card p-4 sm:p-8 print:rounded-none print:border-0 print:p-0">
        <div className="hidden"><ReportPrintMetadata portrait cover ownDigits pageName="ownerReport" initialDate={today} locale={locale}
          dateLabel={t("printDate")} pageLabel={t("page")} title={`${nav("brand")} · ${t("title")}`} month={period} /></div>

        <div>
          <Title text={period} note={nav("brand")} />
          {isCurrentMonth ? <p className="mt-3 text-muted-foreground print:mt-[2mm] print:text-[11pt]">{t("running")}</p> : null}

          <Answer title={isCurrentMonth ? t(outcome) : t(`${outcome}Past`, { month: monthName })} amount={profit ? taka(profit) : undefined} tone={profit < 0 ? "text-destructive" : "text-success"}>
            <Lines rows={lines([
              { key: "rent", name: t("rentIn"), amount: result.rent },
              { key: "otherIncome", name: t("otherIncome"), amount: result.otherIncome },
              { key: "landlords", name: t("lessLandlords"), amount: -result.landlords },
              { key: "salary", name: t("lessSalary"), amount: -result.salary },
              { key: "otherCost", name: t("lessOther"), amount: -result.otherCost },
            ])} />
          </Answer>

          {result.markets.length ? (
            <Answer title={t("byMarket")}>
              <table className="w-full text-lg print:text-[14pt]">
                <thead>
                  <tr className={cn(row, "text-base text-muted-foreground print:text-[11.5pt]")}>
                    <th scope="col" className="py-1.5 text-start font-semibold">{t("market")}</th>
                    <th scope="col" className="py-1.5 ps-3 text-end font-semibold">{t("profitColumn")}</th>
                    <th scope="col" className="py-1.5 ps-3 text-end font-semibold">{t("lossColumn")}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.markets.map((market, index) => (
                    <tr key={market.id ?? "office"} className={row}>
                      <th scope="row" className={label}>{market.name ?? t("office")}</th>
                      <td className={cn(figure, "text-success")}>{marketProfits[index] >= 0 ? money(marketProfits[index]) : null}</td>
                      <td className={cn(figure, "text-destructive")}>{marketProfits[index] < 0 ? money(marketProfits[index]) : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Answer>
          ) : null}

          <Answer title={t("toGet")} amount={taka(Math.round(toGet.total))}>
            <Lines rows={lines([
              { key: "now", name: t("rentOf", { month: monthName }), amount: toGet.thisMonth },
              { key: "earlier", name: t("rentEarlier"), amount: toGet.earlier },
            ])} />
          </Answer>

          <Answer title={t("toPay", { month: monthName })} amount={taka(Math.round(toPay.total))}>
            <Lines rows={lines([
              { key: "landlords", name: t("payLandlords"), amount: toPay.landlords },
              { key: "salary", name: t("paySalary"), amount: toPay.salary },
              { key: "bills", name: t("payBills"), amount: toPay.bills },
            ])} />
          </Answer>
        </div>

        <div className="mt-12 print:mt-0 print:break-before-page">
          <Title text={t("owingTitle")} note={t("owingAsOf", { date: today })} />
          {owing.length
            ? <RentMonthGrid markets={owing} month={month} amountLabel={(amount) => t("owed", { amount })} />
            : <p className="mt-4 text-lg">{t("noneOwing")}</p>}
        </div>

        <div className="mt-12 break-inside-avoid print:mt-[5mm]">
          <Title text={t("cashTitle")} note={t("cashNote")} />
          <div className="grid gap-x-10 sm:grid-cols-2 print:grid-cols-2 print:gap-x-[12mm]">
            <Answer small title={t("cameIn")} amount={taka(Math.round(cash.cameIn.total))}>
              <Lines small rows={lines(cash.cameIn.rows.map((line) => ({ key: line.kind, name: t(`in_${line.kind}`), amount: line.amount })))} />
            </Answer>
            <Answer small title={t("wentOut")} amount={taka(Math.round(cash.wentOut.total))}>
              <Lines small rows={lines(cash.wentOut.rows.map((line) => ({ key: line.kind, name: t(`out_${line.kind}`), amount: line.amount })))} />
            </Answer>
          </div>
          <Answer small title={t(cashChange < 0 ? "cashDown" : "cashUp")} amount={taka(cashChange)} />
          <p className="mt-2 text-muted-foreground print:text-[11pt]">{t("notProfit")}{toPay.landlords + toPay.salary > 0 ? ` ${t("stillToPay")}` : ""}</p>
        </div>
      </article>
    </div>
  );
}
