import { Link, redirect } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { getLocale, getTranslations } from "next-intl/server";
import { TrendingUp, CheckCircle2, AlertTriangle, Percent, FileText } from "lucide-react";
import { getRentCollectionData } from "@/lib/tenants-data";
import { countReadyBills } from "@/lib/ready-bills-data";
import { RentCollectionTable } from "@/components/properties/rent-collection-table";
import { MobileRentList } from "@/components/mobile/mobile-rent-list";
import { StatTile } from "@/components/stat-tile";
import { formatTaka, monthLabel } from "@/lib/format";
import { isMonthPastDue, RENT_DUE_DAY } from "@/lib/rent-ledger";
import { prisma } from "@/lib/prisma";
import { requireCurrentUser } from "@/lib/auth/session";
import { findRentBill } from "@/lib/rent-bill-search";
import { RentBillSearch } from "@/components/properties/rent-bill-search";
import { RentMonthSelect } from "@/components/properties/rent-month-select";
import { rentBillNote, rentCashNote } from "@/lib/rent-cash-note";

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
  const locale = await getLocale();
  // This month's rent isn't late until the 10th, so it shows amber until then.
  const pendingPastDue = isMonthPastDue(rentCollection.selectedMonth, RENT_DUE_DAY);

  return (
    <>
    <div className="order-last flex flex-wrap justify-end gap-2 md:order-none print:hidden">
      <Button variant="outline" render={<Link href="/rent/arrears" />} nativeButton={false}>
        <FileText className="size-4" />{arrears("title")}
      </Button>
      <Button variant="outline" render={<Link href={`/rent/report?month=${rentCollection.selectedMonth}`} />} nativeButton={false}>
        <FileText className="size-4" />{t("monthlyReportTitle")}
      </Button>
    </div>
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
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t("rentCollectionTitle")}</h1>
          <p className="text-sm text-muted-foreground">{t("rentPageSubtitle")}</p>
        </div>
        <RentMonthSelect months={rentCollection.availableMonths} selectedMonth={rentCollection.selectedMonth} tenantLeaseId={tenantLeaseId} />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
        <StatTile
          label={t("expectedIncome")}
          value={formatTaka(totalDue)}
          icon={TrendingUp}
          tone="default"
        />
        <StatTile
          label={t("collectedForMonth")}
          value={formatTaka(cash.total)}
          icon={CheckCircle2}
          tone="success"
          hint={
            <>
              <span className="block">{rentCashNote(t, cash, rentCollection.selectedMonth, locale)}</span>
              <span className="block">{rentBillNote(t, cash.total, billCash)}</span>
            </>
          }
        />
        <StatTile
          label={t("collectionPendingAmount")}
          value={formatTaka(totalRemaining)}
          icon={AlertTriangle}
          tone={totalRemaining <= 0 ? "default" : pendingPastDue ? "destructive" : "warning"}
          hint={totalRemaining > 0 && !pendingPastDue ? t("collectionDueBy", { day: RENT_DUE_DAY }) : undefined}
        />
        <StatTile
          label={t("collectionRate")}
          value={`${collectionRate}%`}
          icon={Percent}
          tone="teal"
          hint={t("rentDuesCollected", { month: monthLabel(rentCollection.selectedMonth, locale), amount: formatTaka(totalCollected) })}
        />
      </div>

      <RentCollectionTable key={tenantLeaseId ?? "all"} payments={payments} departedReceipts={departedReceipts} selectedMonth={rentCollection.selectedMonth} tenantLeaseId={tenantLeaseId} readyBills={readyBills} />
    </div>
    </>
  );
}
