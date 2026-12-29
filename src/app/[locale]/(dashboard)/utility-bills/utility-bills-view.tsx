import { ReportMonthSelect } from "@/components/properties/report-month-select";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { getTranslations } from "next-intl/server";
import { FileText, Gauge, Landmark } from "lucide-react";
import { getAllUtilityBillsData } from "@/lib/utility-bills-data";
import { AddUtilityBillDialogGlobal } from "@/components/properties/add-utility-bill-dialog-global";
import { UtilityBillsTable } from "@/components/properties/utility-bills-table";
import { MobileUtilityBillsList } from "@/components/mobile/mobile-utility-bills-list";
import { PageHeader } from "@/components/page-header";
import { SummaryCard } from "@/components/summary-card";
import { formatTaka } from "@/lib/format";

export async function UtilityBillsView({ month, openAddForm = false, unpaidOnly = false }: {
  month?: string;
  openAddForm?: boolean;
  unpaidOnly?: boolean;
}) {
  const [t, nav] = await Promise.all([getTranslations("Properties"), getTranslations("Nav")]);
  const { bills, properties, totalUnpaid, unpaidCount, paidThisMonth, paymentRate, selectedMonth, currentMonth, availableMonths } =
    await getAllUtilityBillsData(month);

  const basePath = unpaidOnly ? "/utility-bills/arrears" : "/utility-bills";
  const viewPath = selectedMonth ? `${basePath}?month=${selectedMonth}` : basePath;
  const visibleBills = unpaidOnly
    ? bills.filter((bill) => bill.month < currentMonth && bill.status !== "PAID" && bill.amount > bill.paidAmount)
    : bills;
  const visibleUnpaid = unpaidOnly ? visibleBills.reduce((total, bill) => total + bill.amount - bill.paidAmount, 0) : totalUnpaid;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6">
      <PageHeader
        title={unpaidOnly ? nav("utilityArrears") : t("utilityBillsSection")}
        subtitle={t(unpaidOnly ? "utilityArrearsSubtitle" : "utilityBillsPageSubtitle")}
        month={<ReportMonthSelect month={selectedMonth ?? "ALL"} months={unpaidOnly ? availableMonths.filter((m) => m < currentMonth) : availableMonths} basePath={basePath} allowAll />}
        actions={unpaidOnly ? null : (
          <>
            <Button render={<Link href={`/utility-bills/meter${selectedMonth ? `?month=${selectedMonth}` : ""}`} />} nativeButton={false}><Gauge className="size-4" />{t("meterPageTitle")}</Button>
            <Button variant="outline" render={<Link href={`/utility-bills/office${selectedMonth ? `?month=${selectedMonth}` : ""}`} />} nativeButton={false}><Landmark className="size-4" />{t("officePayTitle")}</Button>
            <Button variant="outline" render={<Link href={`/utility-bills/report${selectedMonth ? `?month=${selectedMonth}` : ""}`} />} nativeButton={false}><FileText className="size-4" />{t("reportShort")}</Button>
            {properties.length > 0 ? <AddUtilityBillDialogGlobal
              key={String(openAddForm)}
              properties={properties}
              dismissTo={openAddForm ? viewPath : undefined}
            /> : null}
          </>
        )}
      />

      {unpaidOnly ? (
        <SummaryCard
          label={t("totalUnpaid")}
          value={formatTaka(visibleUnpaid, 2)}
          tone={visibleUnpaid > 0 ? "destructive" : "default"}
          items={[{ label: t("unpaidBillsCount"), value: String(visibleBills.length) }]}
        />
      ) : (
        <SummaryCard
          label={t("totalUnpaid")}
          value={formatTaka(visibleUnpaid)}
          tone={visibleUnpaid > 0 ? "destructive" : "default"}
          progress={bills.length > 0 ? { pct: paymentRate, label: t("billPaymentRate") } : undefined}
          note={bills.length > 0 ? t("billsSettledOf", { rate: paymentRate }) : undefined}
          items={[
            { label: t("unpaidBillsCount"), value: String(unpaidCount) },
            { label: t("utilityReportSettled"), value: formatTaka(paidThisMonth), tone: "success" },
          ]}
        />
      )}

      <MobileUtilityBillsList key={viewPath} bills={visibleBills} unpaidOnly={unpaidOnly} returnTo={unpaidOnly ? viewPath : undefined} />
      <div className="hidden md:block">
        <UtilityBillsTable
          key={viewPath}
          bills={visibleBills}
          unpaidOnly={unpaidOnly}
          returnTo={unpaidOnly ? viewPath : undefined}
          showPropertyColumn
          propertyOptions={properties.map((p) => ({ id: p.id, name: p.name }))}
        />
      </div>
    </div>
  );
}
