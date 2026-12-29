import { ReportMonthSelect } from "@/components/properties/report-month-select";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { getTranslations } from "next-intl/server";
import { FileText } from "lucide-react";
import { getAllTransactionsData, getOwnExpenseCategories, getPropertyUnitOptions } from "@/lib/transactions-data";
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
import { receivedByMethod } from "@/lib/combined-rent";
import { dhakaISO, dhakaTodayISO } from "@/lib/dhaka-time";
import { paymentMethodLabel } from "@/lib/payment-method";

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<{ month?: string; add?: string }> }) {
  const { month, add } = await searchParams;
  const openAddForm = add === "expense";
  const openWithdrawalForm = add === "withdrawal";
  const t = await getTranslations("Properties");
  const currentUser = await getCurrentUser();
  const [{ transactions, totalIncome, totalExpense, net, entryCount, selectedMonth, availableMonths }, propertyUnitOptions, ownCategories] =
    await Promise.all([getAllTransactionsData(month), getPropertyUnitOptions(), getOwnExpenseCategories()]);

  // Money in, by the way it came: to check the cash box, bKash and the bank against the day's work.
  const today = dhakaTodayISO();
  const incoming = selectedMonth ? transactions.filter((entry) => entry.direction === "INCOMING") : [];
  // An entry with no method written still shows, so the line adds up to all the money that came in.
  const byMethod = (entries: typeof incoming) => {
    const rows = receivedByMethod(entries.map(({ method, amount }) => ({ method, amount }))).map((row) => ({ name: paymentMethodLabel(t, row.method), amount: row.amount }));
    const noMethod = entries.reduce((sum, entry) => sum + (entry.method ? 0 : Math.round(entry.amount * 100)), 0) / 100;
    return noMethod > 0 ? [...rows, { name: t("moneyUnplacedTitle"), amount: noMethod }] : rows;
  };
  const methodTotals = [
    { label: t("methodTotalsToday"), rows: byMethod(incoming.filter((entry) => dhakaISO(entry.date) === today)) },
    { label: t("methodTotalsMonth"), rows: byMethod(incoming) },
  ].filter(({ rows }) => rows.length > 0);

  const places = propertyUnitOptions.map(({ id, name }) => ({ id, name }));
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
            {currentUser?.role === "ADMIN" ? (
              <AddOwnerWithdrawalDialogGlobal
                key={`withdrawal-${openWithdrawalForm}`}
                dismissTo={openWithdrawalForm ? dismissAddFormTo : undefined}
              />
            ) : null}
            <AddExpenseDialogGlobal
              key={String(openAddForm)}
              properties={propertyUnitOptions}
              ownCategories={ownCategories}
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
          {methodTotals.length ? (
            <dl className="grid gap-2 rounded-xl border bg-card px-4 py-3 text-sm">
              {methodTotals.map(({ label, rows }) => (
                <div key={label} className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
                  <dt className="w-full font-semibold sm:w-48">{label}</dt>
                  {rows.map((row) => (
                    <dd key={row.name}><span className="text-muted-foreground">{row.name}</span> <strong className="tabular-nums">{formatTaka(row.amount)}</strong></dd>
                  ))}
                </div>
              ))}
              <p className="text-muted-foreground">{t("methodTotalsHint")}</p>
              <Link href="/money" className="justify-self-start font-medium text-primary hover:underline">{t("moneySeeBalances")} →</Link>
            </dl>
          ) : null}
          <MobileTransactionsList key={selectedMonth} transactions={transactions} canReverse={currentUser?.role === "ADMIN"} places={places} ownCategories={ownCategories} />
          <div className="hidden md:block">
            <TransactionsTable key={selectedMonth} transactions={transactions} canReverse={currentUser?.role === "ADMIN"} places={places} ownCategories={ownCategories} />
          </div>
        </>
      ) : (
        <TransactionMonths months={summarizeByMonth(transactions)} />
      )}
    </div>
  );
}
