import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { ReportsView } from "@/components/properties/reports-view";
import { formatDate, monthLabel, shortMonthLabel } from "@/lib/format";
import { getReportsData } from "@/lib/reports-data";

// The month's income and expense for the whole business, on its own page like every other report.
export default async function ProfitReportPage() {
  const [t, locale, data] = await Promise.all([getTranslations("Properties"), getLocale(), getReportsData()]);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4">
      <div className="print:hidden">
        <Button variant="outline" render={<Link href="/reports" />} nativeButton={false}>
          <ArrowLeft className="size-4" />{t("allReports")}
        </Button>
      </div>
      <ReportsView {...data} generatedDate={formatDate(new Date(), locale)}
        labels={Object.fromEntries(data.months.map((m) => [m.month, {
          full: monthLabel(m.month, locale), short: shortMonthLabel(m.month, locale),
        }]))} />
    </div>
  );
}
