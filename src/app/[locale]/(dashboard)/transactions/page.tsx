import { ReportMonthSelect } from "@/components/properties/report-month-select";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { getTranslations } from "next-intl/server";
import { FileText } from "lucide-react";
import { getAllTransactionsData, getPropertyUnitOptions } from "@/lib/transactions-data";
import { TransactionsTable } from "@/components/properties/transactions-table";
import { getCurrentUser } from "@/lib/auth/session";
import { MobileTransactionsList } from "@/components/mobile/mobile-transactions-list";
import { AddExpenseDialogGlobal } from "@/components/properties/add-expense-dialog-global";
import { AddOwnerWithdrawalDialogGlobal } from "@/components/properties/add-owner-withdrawal-dialog-global";
import { PageHeader } from "@/components/page-header";
import { SummaryCard, netTone } from "@/components/summary-card";
import { formatTaka } from "@/lib/format";
import { TransactionMonths } from "@/components/properties/transaction-months";
import { summarizeByMonth } from "@/lib/transaction-months";

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<{ month?: string; add?: string }> }) {
  const { month, add } = await searchParams;
  const openAddForm = add === "expense";
  const openWithdrawalForm = add === "withdrawal";
  const t = await getTranslations("Properties");
  const currentUser = await getCurrentUser();
  const [{ transactions, totalIncome, totalExpense, net, entryCount, selectedMonth, availableMonths }, propertyUnitOptions] =
    await Promise.all([getAllTransactionsData(month), getPropertyUnitOptions()]);

  const dismissAddFormTo = selectedMonth ? `/transactions?month=${selectedMonth}` : "/transactions";

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6">
      <PageHeader
        title={t("transactionsPageTitle")}
        subtitle={t("transactionsPageSubtitle")}
        month={<ReportMonthSelect month={selectedMonth ?? "ALL"} months={availableMonths} basePath="/transactions" allowAll />}
        actions={
          <>
            <Button variant="outline" render={<Link href={`/transactions/report${selectedMonth ? `?month=${selectedMonth}` : ""}`} />} nativeButton={false}><FileText className="size-4" />{t("reportShort")}</Button>
            <AddOwnerWithdrawalDialogGlobal
              key={`withdrawal-${openWithdrawalForm}`}
              dismissTo={openWithdrawalForm ? dismissAddFormTo : undefined}
            />
            <AddExpenseDialogGlobal
              key={String(openAddForm)}
              properties={propertyUnitOptions}
              dismissTo={openAddForm ? dismissAddFormTo : undefined}
            />
          </>
        }
      />

      <SummaryCard
        label={t("periodOperatingNet")}
        value={formatTaka(net)}
        tone={netTone(net)}
        note={t("monthEntries", { count: String(entryCount) })}
        items={[
          { label: t("periodOperatingIncome"), value: formatTaka(totalIncome), tone: "success" },
          { label: t("periodOperatingExpense"), value: formatTaka(totalExpense), tone: "destructive" },
        ]}
      />

      {/* All months at once is too long to read, so it is one line per month; a month opens its entries. */}
      {selectedMonth ? (
        <>
          <Link href="/transactions" className="self-start text-sm font-medium text-primary hover:underline">← {t("allMonths")}</Link>
          <MobileTransactionsList key={selectedMonth} transactions={transactions} canReverse={currentUser?.role === "ADMIN"} />
          <div className="hidden md:block">
            <TransactionsTable key={selectedMonth} transactions={transactions} canReverse={currentUser?.role === "ADMIN"} />
          </div>
        </>
      ) : (
        <TransactionMonths months={summarizeByMonth(transactions)} />
      )}
    </div>
  );
}
