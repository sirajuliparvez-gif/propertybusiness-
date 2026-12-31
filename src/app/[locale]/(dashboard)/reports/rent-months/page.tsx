import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { InvoicePrintButton } from "@/components/properties/invoice-print-button";
import { RentMonthGrid } from "@/components/properties/rent-month-grid";
import { ReportMonthSelect } from "@/components/properties/report-month-select";
import { ReportPrintMetadata } from "@/components/properties/report-print-metadata";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { monthLabel } from "@/lib/format";
import { getMonthRentPaid } from "@/lib/owner-month-report-data";
import { reportAmount, reportDate, reportDigits, reportMonthName } from "@/lib/report-format";

// The rent that came in during a month, shop by shop, under the month it was paid for.
export default async function RentMonthsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month: requested } = await searchParams;
  const [{ month, months, markets, total }, t, tp, nav, locale] = await Promise.all([
    getMonthRentPaid(requested), getTranslations("RentMonths"), getTranslations("Properties"), getTranslations("Nav"), getLocale(),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="flex flex-col gap-3 print:hidden">
        <Button variant="outline" className="w-fit" render={<Link href="/reports" />} nativeButton={false}>
          <ArrowLeft className="size-4" />{tp("allReports")}
        </Button>
        <PageHeader title={t("title")} month={<ReportMonthSelect month={month} months={months} basePath="/reports/rent-months" />} actions={<InvoicePrintButton />} />
      </div>

      <article data-testid="rent-months" className="owner-report rounded-xl border bg-card p-4 sm:p-8 print:rounded-none print:border-0 print:p-0">
        <div className="hidden"><ReportPrintMetadata portrait cover ownDigits pageName="rentMonths" initialDate={reportDate(new Date(), locale)} locale={locale}
          dateLabel={t("printDate")} pageLabel={t("page")} title={`${nav("brand")} · ${t("title")}`} month={reportDigits(monthLabel(month, locale), locale)} /></div>
        <div className="flex flex-wrap items-end justify-between gap-x-4 border-b-2 border-primary pb-2 text-primary print:pb-[2.5mm]">
          <h2 className="text-2xl leading-tight font-bold print:text-[18pt]">{t("docTitle", { month: reportMonthName(month, locale) })}</h2>
          <p className="print:text-[12pt]">{t("total", { amount: reportAmount(total, locale) })}</p>
        </div>
        {markets.length
          ? <RentMonthGrid compact markets={markets} month={month} amountLabel={(amount) => t("paid", { amount })} />
          : <p className="mt-4 text-lg">{t("empty")}</p>}
      </article>
    </div>
  );
}
