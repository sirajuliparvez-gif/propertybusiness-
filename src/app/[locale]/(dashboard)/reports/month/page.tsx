import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { InvoiceHeader } from "@/components/invoice-header";
import { PageHeader } from "@/components/page-header";
import { InvoicePrintButton } from "@/components/properties/invoice-print-button";
import { MonthPicture } from "@/components/properties/month-picture";
import { ReportMonthSelect } from "@/components/properties/report-month-select";
import { ReportPrintMetadata } from "@/components/properties/report-print-metadata";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { formatDate, monthLabel } from "@/lib/format";
import { getMonthStory } from "@/lib/month-story-data";

// The month on one page for someone who has never read a report.
export default async function MonthStoryPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month: requested } = await searchParams;
  const [t, tp, nav, locale, story] = await Promise.all([
    getTranslations("MonthStory"), getTranslations("Properties"), getTranslations("Nav"), getLocale(), getMonthStory(requested),
  ]);
  const name = monthLabel(story.month, locale);
  const title = story.isCurrentMonth ? t("title") : t("titlePast", { month: name });

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div className="flex flex-col gap-3 print:hidden">
        <Button variant="outline" className="w-fit" render={<Link href="/reports" />} nativeButton={false}>
          <ArrowLeft className="size-4" />{tp("allReports")}
        </Button>
        <PageHeader title={title} month={<ReportMonthSelect month={story.month} months={story.months} basePath="/reports/month" />} actions={<InvoicePrintButton />} />
      </div>

      <article data-testid="month-story" className="flex flex-col gap-4 print:gap-3 print:px-px">
        <div className="hidden print:block">
          <InvoiceHeader brand={nav("brand")} title={title} subtitle={story.isCurrentMonth ? name : undefined}
            details={<div className="hidden"><ReportPrintMetadata portrait pageName="monthStory" initialDate={formatDate(new Date(), locale)} locale={locale}
              dateLabel={t("printed")} pageLabel={t("page")} title={`${nav("brand")} · ${title}`} month={name} /></div>} />
        </div>
        <MonthPicture story={story} t={t} locale={locale} />
      </article>
    </div>
  );
}
