import { Link, redirect } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { getLocale, getTranslations } from "next-intl/server";
import { FileText } from "lucide-react";
import { getRentCollectionData } from "@/lib/tenants-data";
import { countReadyBills } from "@/lib/ready-bills-data";
import { RentCollectionTable } from "@/components/properties/rent-collection-table";
import { MobileRentList } from "@/components/mobile/mobile-rent-list";
import { PageHeader } from "@/components/page-header";
import { RentSummary } from "@/components/properties/rent-summary";
import { prisma } from "@/lib/prisma";
import { requireCurrentUser } from "@/lib/auth/session";
import { findRentBill } from "@/lib/rent-bill-search";
import { RentBillSearch } from "@/components/properties/rent-bill-search";
import { RentMonthSelect } from "@/components/properties/rent-month-select";

export default async function RentCollectionPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; tenant?: string; billSearch?: string; billMarket?: string; billMonth?: string }>;
}) {
  const t = await getTranslations("Properties");
  const arrears = await getTranslations("RentArrears");
  const { month, tenant, billSearch, billMarket, billMonth } = await searchParams;
  const query = typeof billSearch === "string" ? billSearch.trim().slice(0, 48) : undefined;
  const marketId = typeof billMarket === "string" ? billMarket : undefined;
  const lookupMonth = typeof billMonth === "string" ? billMonth : undefined;
  let searchError: string | undefined;
  if (query) {
    await requireCurrentUser();
    const result = await findRentBill(query, marketId, lookupMonth);
    if (result.bill) {
      redirect({ href: `/rent/${encodeURIComponent(result.bill.tenantLeaseId)}/invoice?month=${result.bill.month}&tenant=1`, locale: await getLocale() });
    }
    searchError = result.error;
  }
  const tenantLeaseId = typeof tenant === "string" && tenant ? tenant : undefined;
  const [rentCollection, markets, readyBills] = await Promise.all([
    getRentCollectionData(month, tenantLeaseId),
    prisma.property.findMany({
      where: { OR: [{ deletedAt: null }, { rentBillNumbers: { some: {} } }] },
      select: { id: true, name: true, billMarketCode: true },
      orderBy: { name: "asc" },
    }),
    // Bills waiting to be printed in every month, for the print-all button.
    countReadyBills(),
  ]);
  const { payments, departedReceipts, cash, billCash, totalDue, totalCollected, totalRemaining, collectionRate } = rentCollection;

  const reportLinks = (
    <>
      <Button variant="outline" render={<Link href="/rent/arrears" />} nativeButton={false}>
        <FileText className="size-4" />{arrears("title")}
      </Button>
      <Button variant="outline" render={<Link href={`/rent/report?month=${rentCollection.selectedMonth}`} />} nativeButton={false}>
        <FileText className="size-4" />{t("monthlyReportTitle")}
      </Button>
    </>
  );

  return (
    <>
    <div className="hidden md:block">
      <PageHeader title={t("rentCollectionTitle")} subtitle={t("rentPageSubtitle")} actions={reportLinks}
        month={<RentMonthSelect months={rentCollection.availableMonths} selectedMonth={rentCollection.selectedMonth} tenantLeaseId={tenantLeaseId} />} />
    </div>
    <div className="order-last flex flex-wrap justify-end gap-2 md:hidden print:hidden">{reportLinks}</div>
    {tenantLeaseId ? (
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
        <span>{payments[0]?.tenantName ?? t("rentSelectedTenant")}</span>
        <Button size="sm" variant="outline" render={<Link href={`/rent?month=${rentCollection.selectedMonth}`} />} nativeButton={false}>
          {t("rentShowAllTenants")}
        </Button>
      </div>
    ) : null}
    {/* Stays on top while a bill-number search is in progress, so its result is seen. */}
    <div className={query ? undefined : "order-last md:order-none"}>
      <RentBillSearch markets={markets} month={rentCollection.selectedMonth} months={rentCollection.availableMonths} query={query}
        marketId={marketId} billMonth={lookupMonth} error={searchError} />
    </div>
    <MobileRentList key={tenantLeaseId ?? "all"} {...rentCollection} tenantLeaseId={tenantLeaseId} readyBills={readyBills} />
    <div className="hidden min-w-0 flex-1 flex-col gap-6 md:flex">
      <RentSummary month={rentCollection.selectedMonth} totalDue={totalDue} totalCollected={totalCollected} totalRemaining={totalRemaining}
        collectionRate={collectionRate} cash={cash} billCash={billCash} />

      <RentCollectionTable key={tenantLeaseId ?? "all"} payments={payments} departedReceipts={departedReceipts} selectedMonth={rentCollection.selectedMonth} tenantLeaseId={tenantLeaseId} readyBills={readyBills} />
    </div>
    </>
  );
}
