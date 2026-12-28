import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { MeterSheet } from "@/components/properties/meter-sheet";
import { ReportMonthSelect } from "@/components/properties/report-month-select";
import { getMeterSheet } from "@/lib/meter-sheet-data";

export default async function MeterReadingPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  const [t, sheet] = await Promise.all([getTranslations("Properties"), getMeterSheet(month)]);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5">
      <PageHeader
        title={t("meterPageTitle")}
        subtitle={t("meterPageSubtitle")}
        month={<ReportMonthSelect month={sheet.month} months={sheet.availableMonths} basePath="/utility-bills/meter" />}
        actions={<Button variant="outline" render={<Link href="/utility-bills" />} nativeButton={false}><ArrowLeft className="size-4" />{t("utilityBillsSection")}</Button>}
      />
      {sheet.markets.length ? <MeterSheet key={sheet.month} sheet={sheet} /> : <Card className="p-4 text-sm">{t("meterNoShops")}</Card>}
    </div>
  );
}
