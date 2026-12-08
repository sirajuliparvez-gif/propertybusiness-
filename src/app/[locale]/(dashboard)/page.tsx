import { resolveListMonth } from "@/lib/list-month";
import { transactionTypeLabels } from "@/lib/transaction-type-labels";
import { dashboardYears } from "@/lib/dashboard-period";
import { DashboardMonthPicker } from "@/components/dashboard/dashboard-month-picker";
import { getLocale, getTranslations } from "next-intl/server";
import {
  Building2,
  Users,
  TrendingUp,
  TrendingDown,
  Wallet,
  AlertCircle,
  DoorOpen,
  Percent,
  ArrowUpRight,
  ArrowDownRight,
  ArrowRightLeft,
  History,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { formatDate, formatTaka, monthLabel } from "@/lib/format";
import { StatTile } from "@/components/stat-tile";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  getActionRequiredData,
  getDashboardFinancials,
  getPropertyPerformance,
  getOccupancyStats,
  getCashFlowForecast,
  getTotalOutstanding,
} from "@/lib/dashboard-data";
import { getDashboardRentCollection } from "@/lib/dashboard-ledger-data";
import { ActionRequired, Reminders } from "@/components/dashboard/action-required";
import { getRentPaidThrough, getRentTakenThisMonth } from "@/lib/rent-paid-through-data";
import { IncomeExpenseChart } from "@/components/dashboard/income-expense-chart";
import { PropertyPerformance } from "@/components/dashboard/property-performance";
import { MobileDashboard } from "@/components/mobile/mobile-dashboard";

export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;

async function getDashboardData(requestedMonth?: string) {
  const scope = resolveListMonth(requestedMonth);
  const selectedMonth = scope.selectedMonth ?? scope.currentMonth;
  const monthStart = scope.start;
  const monthEnd = scope.end;

  const [
    activeProperties,
    activeTenantLeases,
    utilityExpenseAgg,
    recentTransactions,
    actionRequired,
    financials,
    propertyPerformance,
    occupancy,
    cashFlowForecast,
    totalOutstanding,
    rentCollection,
  ] = await Promise.all([
    prisma.property.count({ where: { status: "ACTIVE" } }),
    prisma.tenantLease.count({ where: { status: "ACTIVE" } }),
    // Broken out separately so the expense stat tile can show how much of
    // this month's outgoing money was a company-absorbed utility bill
    // (penalty/loss) instead of that being invisible inside one lump sum.
    prisma.transaction.aggregate({
      _sum: { amount: true },
      where: { type: "UTILITY_EXPENSE", date: { gte: monthStart, lt: monthEnd } },
    }),
    prisma.transaction.findMany({
      take: 6,
      where: { date: { gte: monthStart, lt: monthEnd } },
      orderBy: { date: "desc" },
      include: {
        property: { select: { name: true } },
        recordedBy: { select: { name: true } },
        tenantLease: { select: { tenant: { select: { name: true } }, unit: { select: { label: true } } } },
        rentPayment: { select: { tenantLease: { select: { tenant: { select: { name: true } }, unit: { select: { label: true } } } } } },
      },
    }),
    getActionRequiredData(),
    getDashboardFinancials(selectedMonth),
    getPropertyPerformance(selectedMonth),
    getOccupancyStats(),
    getCashFlowForecast(),
    getTotalOutstanding(),
    getDashboardRentCollection(selectedMonth),
  ]);
  // The first year with any money recorded, so the year picker offers every year there is data for.
  // Also, for this month's rows in the "rent due" list: how far each has paid and the rent taken
  // this month, so their money button asks the same questions as on the Rent page.
  const askLeaseIds = actionRequired.rentDue.filter((row) => row.month === scope.currentMonth).map((row) => row.tenantLeaseId);
  const [firstTransaction, firstRentMonth, rentPaidThrough, rentTakenThisMonth] = await Promise.all([
    prisma.transaction.aggregate({ _min: { date: true } }),
    prisma.rentPayment.aggregate({ _min: { month: true } }),
    getRentPaidThrough(askLeaseIds),
    getRentTakenThisMonth(askLeaseIds),
  ]);
  const firstYears = [
    firstTransaction._min.date ? firstTransaction._min.date.getFullYear() : null,
    firstRentMonth._min.month ? Number(firstRentMonth._min.month.slice(0, 4)) : null,
  ].filter((year): year is number => year != null && Number.isFinite(year));

  const { monthly: monthlyFinancials, yearly: yearlyFinancials } = financials;
  const income = monthlyFinancials[monthlyFinancials.length - 1]?.income ?? 0;
  const expense = monthlyFinancials[monthlyFinancials.length - 1]?.expense ?? 0;
  const utilityExpense = utilityExpenseAgg._sum.amount ? Number(utilityExpenseAgg._sum.amount) : 0;

  return {
    selectedMonth,
    currentMonth: scope.currentMonth,
    availableYears: dashboardYears(firstYears.length ? Math.min(...firstYears) : null, scope.currentMonth),
    activeProperties,
    activeTenantLeases,
    vacantUnits: occupancy.totalUnits - occupancy.occupiedUnits,
    totalUnits: occupancy.totalUnits,
    occupancyRate: occupancy.occupancyRate,
    income,
    expense,
    utilityExpense,
    net: income - expense,
    recentTransactions,
    actionRequired,
    rentAsk: { paidThrough: rentPaidThrough, rentTakenThisMonth },
    monthlyFinancials,
    yearlyFinancials,
    propertyPerformance,
    cashFlowForecast,
    totalOutstanding,
    rentCollection,
  };
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ month?: string; dues?: string }> }) {
  const { month, dues } = await searchParams;
  const locale = await getLocale();
  const t = await getTranslations("Dashboard");
  const tp = await getTranslations("Properties");
  const data = await getDashboardData(month);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-8">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t("title")}</h1>

      {/* Today: what is owed and what needs doing now. The month picker below never changes it. */}
      <section aria-labelledby="dashboard-today" className="flex min-w-0 flex-col gap-4">
        <div>
          <h2 id="dashboard-today" className="text-lg font-semibold">{t("todaySection")}</h2>
          <p className="text-xs text-muted-foreground">{t("todaySectionHint", { date: formatDate(new Date(), locale) })}</p>
        </div>
        <div className="hidden grid-cols-2 gap-3 sm:gap-4 md:grid md:grid-cols-5">
          <StatTile
            label={t("activeProperties")}
            value={String(data.activeProperties)}
            icon={Building2}
            tone="default"
          />
          <StatTile
            label={t("activeTenants")}
            value={String(data.activeTenantLeases)}
            icon={Users}
            tone="violet"
          />
          <StatTile
            label={t("occupancyRate")}
            value={`${data.occupancyRate}%`}
            icon={Percent}
            tone="teal"
          />
          <StatTile
            label={t("vacantUnits")}
            value={`${data.vacantUnits} / ${data.totalUnits}`}
            icon={DoorOpen}
            tone={data.vacantUnits > 0 ? "warning" : "teal"}
          />
          <StatTile
            label={t("totalOutstanding")}
            value={formatTaka(data.totalOutstanding.total)}
            icon={AlertCircle}
            tone={data.totalOutstanding.total > 0 ? "destructive" : "default"}
            hint={
              data.totalOutstanding.total > 0
                ? `${t("rentDue")} ${formatTaka(data.totalOutstanding.rent)}${
                    data.totalOutstanding.rentDeparted > 0
                      ? ` (${t("rentDueDeparted", { amount: formatTaka(data.totalOutstanding.rentDeparted) })})`
                      : ""
                  } · ${t(
                    "utilityDueTab"
                  )} ${formatTaka(data.totalOutstanding.utility)} · ${t("payrollDue")} ${formatTaka(
                    data.totalOutstanding.payroll
                  )}`
                : undefined
            }
          />
        </div>
        <ActionRequired data={data.actionRequired} month={data.selectedMonth} initialTab={dues} rentAsk={data.rentAsk} />
        <div className="grid gap-4 md:grid-cols-2">
          <div className="hidden md:block">
            <Card className="h-full border-none">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
                    <ArrowRightLeft className="size-3.5" />
                  </span>
                  {t("cashFlowForecast")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center justify-between">
                  <span
                    className={cn(
                      "font-mono text-3xl font-bold tracking-tight tabular-nums",
                      data.cashFlowForecast.net >= 0 ? "text-success" : "text-destructive"
                    )}
                  >
                    {formatTaka(data.cashFlowForecast.net)}
                  </span>
                  <div className="text-right text-xs">
                    <p className="text-success">
                      +{formatTaka(data.cashFlowForecast.incoming)} {t("expectedIncoming")}
                    </p>
                    <p className="text-destructive">
                      -{formatTaka(data.cashFlowForecast.outgoing)} {t("expectedOutgoing")}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
          <Reminders data={data.actionRequired} />
        </div>
      </section>

      {/* One month's money in and out; the picker chooses the month. */}
      <section aria-labelledby="dashboard-month" className="flex min-w-0 flex-col gap-4 border-t pt-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="dashboard-month" className="text-lg font-semibold">{t("monthSection", { month: monthLabel(data.selectedMonth, locale) })}</h2>
            <p className="text-xs text-muted-foreground">{t("monthSectionHint")}</p>
          </div>
          <DashboardMonthPicker month={data.selectedMonth} currentMonth={data.currentMonth} years={data.availableYears} />
        </div>
        <MobileDashboard data={data} />
        <div className="hidden min-w-0 flex-col gap-4 md:flex">
          <div className="grid gap-3 sm:gap-4 md:grid-cols-3">
            <StatTile
              label={t("monthlyIncome")}
              value={formatTaka(data.income)}
              icon={TrendingUp}
              tone="success"
            />
            <StatTile
              label={t("monthlyExpense")}
              value={formatTaka(data.expense)}
              icon={TrendingDown}
              tone="destructive"
              hint={data.utilityExpense > 0 ? `${t("utilityExpenseHint")}: ${formatTaka(data.utilityExpense)}` : undefined}
            />
            <Card className="gap-1 border-none">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
                    <Wallet className="size-3.5" />
                  </span>
                  {t("netSelectedMonth")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <span
                  className={cn(
                    "font-mono text-3xl font-bold tracking-tight tabular-nums",
                    data.net >= 0 ? "text-success" : "text-destructive"
                  )}
                >
                  {formatTaka(data.net)}
                </span>
              </CardContent>
            </Card>
          </div>
          <IncomeExpenseChart key={data.selectedMonth} monthly={data.monthlyFinancials} yearly={data.yearlyFinancials} />

          <PropertyPerformance data={data.propertyPerformance} />

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
                  <History className="size-3.5" />
                </span>
                {t("selectedMonthActivity")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {data.recentTransactions.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  {t("noActivity")}
                </p>
              ) : (
                <ul className="divide-y">
                  {data.recentTransactions.map((tx) => {
                    const lease = tx.tenantLease ?? tx.rentPayment?.tenantLease;
                    const tenantName = lease?.tenant.name;
                    return (
                    <li
                      key={tx.id}
                      className="flex items-center justify-between gap-3 py-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={cn(
                            "flex size-8 shrink-0 items-center justify-center rounded-full",
                            tx.direction === "INCOMING"
                              ? "bg-success/15 text-success"
                              : "bg-destructive/15 text-destructive"
                          )}
                        >
                          {tx.direction === "INCOMING" ? (
                            <ArrowUpRight className="size-4" />
                          ) : (
                            <ArrowDownRight className="size-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {tenantName ?? tx.property?.name ?? tp("companyStaffLabel")}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {tenantName ? `${tx.property?.name ?? ""}${lease?.unit.label ? ` · ${lease.unit.label}` : ""} · ` : ""}
                            {tp(transactionTypeLabels[tx.type] ?? "expenseTypeOther")}
                            {tx.recordedBy ? ` · ${t("recordedBy")} ${tx.recordedBy.name}` : ""}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-sm font-semibold tabular-nums">
                        {formatTaka(Number(tx.amount))}
                      </span>
                    </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  );
}
