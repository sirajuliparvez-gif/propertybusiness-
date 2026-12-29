import { Fragment } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { CheckCircle2 } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { OwnerRentTimingDialog } from "@/components/properties/owner-rent-timing-dialog";
import { RecordOwnerRentPaymentDialog } from "@/components/properties/record-owner-rent-payment-dialog";
import { ReportMonthSelect } from "@/components/properties/report-month-select";
import { PageHeader } from "@/components/page-header";
import { SummaryCard } from "@/components/summary-card";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ReversePaymentButton } from "@/components/properties/reverse-payment-button";
import { getCurrentUser } from "@/lib/auth/session";
import { formatDate, formatTaka, monthLabel } from "@/lib/format";
import { paymentMethodLabel } from "@/lib/payment-method";
import { ownerRentGroup, type OwnerRentGroup, timesPaid } from "@/lib/market-owner-rent";
import { getMarketOwnerRent, type MarketOwnerRentRow } from "@/lib/market-owner-rent-data";
import { cn } from "@/lib/utils";

const BASE_PATH = "/market-owner-rent";
// What still needs money comes first, what is finished comes after.
const GROUPS: OwnerRentGroup[] = ["due", "older", "done", "notYet", "notSet"];

export default async function MarketOwnerRentPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month: requestedMonth } = await searchParams;
  const t = await getTranslations("Properties");
  const [locale, user, { month, monthOptions, rows, totals }] = await Promise.all([getLocale(), getCurrentUser(), getMarketOwnerRent(requestedMonth)]);

  const groupTitle: Record<OwnerRentGroup, string> = {
    due: t("marketOwnerRentGroupDue"),
    older: t("marketOwnerRentGroupOlder"),
    done: t("marketOwnerRentDone"),
    notYet: t("marketOwnerRentGroupNotYet"),
    notSet: t("marketOwnerRentNotSet"),
  };
  const groups = GROUPS.map((key) => ({ key, rows: rows.filter((row) => ownerRentGroup(row) === key) })).filter((g) => g.rows.length > 0);
  const paidPct = totals.due > 0 ? Math.min(100, Math.floor((totals.paid / totals.due) * 100)) : 0;

  const market = (row: MarketOwnerRentRow, group: OwnerRentGroup) => {
    const older = t("marketOwnerRentOlder", { count: row.olderCount, amount: formatTaka(row.olderLeft) });
    return (
      <div className="min-w-0">
        <Link href={`/properties/${row.propertyId}`} className="font-medium hover:underline">{row.marketName}</Link>
        {row.ownerName ? <p className="text-xs text-muted-foreground">{row.ownerName}</p> : null}
        <p className="flex flex-wrap items-center gap-x-3 text-xs">
          <OwnerRentTimingDialog propertyId={row.propertyId} marketName={row.marketName} monthsBehind={row.monthsBehind} month={month} />
          <Link href={`${BASE_PATH}/${row.propertyId}`} className="text-primary hover:underline max-md:py-1.5">{t("ownerRentHistory")}</Link>
        </p>
        {row.oldestMonth && group === "due" ? (
          <div>
            <RecordOwnerRentPaymentDialog
              propertyId={row.propertyId}
              marketName={row.marketName}
              owedMonths={row.owedMonths}
              defaultMonth={row.oldestMonth}
              linkLabel={older}
            />
          </div>
        ) : row.oldestMonth ? <p className="text-xs text-destructive">{older}</p> : null}
        {row.payments.length > 0 ? (
          <details className="text-xs">
            <summary className="w-fit cursor-pointer py-1 text-muted-foreground hover:text-foreground">{t("marketOwnerRentPayments", { count: timesPaid(row.payments) })}</summary>
            <ul className="flex flex-col">
              {row.payments.map((payment) => {
                const amount = formatTaka(payment.amount);
                return (
                  <li key={payment.id} className="flex items-center gap-2">
                    <span className="tabular-nums">
                      {[formatDate(payment.date, locale), amount, payment.method ? paymentMethodLabel(t, payment.method) : null, payment.unitLabel, payment.notes].filter(Boolean).join(" · ")}
                    </span>
                    {user?.role === "ADMIN" ? (
                      <ReversePaymentButton transactionId={payment.id} kind="ownerRent" compact
                        detail={`${row.marketName} · ${monthLabel(row.rentMonth, locale)}: ${amount}`} />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </details>
        ) : null}
      </div>
    );
  };
  const action = (row: MarketOwnerRentRow, group: OwnerRentGroup) =>
    group === "due" || group === "older" ? (
      <RecordOwnerRentPaymentDialog
        propertyId={row.propertyId}
        marketName={row.marketName}
        owedMonths={row.owedMonths}
        defaultMonth={group === "due" ? row.rentMonth : row.oldestMonth ?? row.rentMonth}
        prominent
      />
    ) : group === "done" ? (
      <CheckCircle2 className="inline size-4 text-success" aria-label={t("marketOwnerRentDone")} />
    ) : group === "notYet" ? null : (
      <Link href={`/properties/${row.propertyId}/edit`} className="text-sm text-primary hover:underline max-md:py-2">{t("marketOwnerRentSet")}</Link>
    );
  // The one amount that matters on a phone: what this button will pay, or what was paid.
  const phoneAmount = (row: MarketOwnerRentRow, group: OwnerRentGroup) =>
    group === "due" ? row.left : group === "older" ? row.olderLeft : group === "done" ? row.paid : null;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5">
      <PageHeader
        title={t("marketOwnerRentTitle")}
        subtitle={t("marketOwnerRentSubtitle")}
        month={<ReportMonthSelect month={month} months={monthOptions} basePath={BASE_PATH} />}
      />

      <SummaryCard
        label={`${t("marketOwnerRentLeft")} · ${monthLabel(month, locale)}`}
        value={formatTaka(totals.left)}
        progress={{ pct: paidPct, label: t("marketOwnerRentPaid") }}
        note={totals.olderLeft > 0 ? <span className="text-destructive">{t("marketOwnerRentOlderTotal", { amount: formatTaka(totals.olderLeft) })}</span> : undefined}
        items={[
          { label: t("marketOwnerRentPaid"), value: formatTaka(totals.paid), tone: "success" },
          { label: t("marketOwnerRentTotalDue"), value: formatTaka(totals.due) },
        ]}
      />

      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("marketOwnerRentEmpty")}</p>
      ) : (
        <>
          <div className="flex flex-col gap-5 md:hidden">
            {groups.map((group) => (
              <section key={group.key}>
                <h2 className="mb-2 text-sm font-semibold">{groupTitle[group.key]} ({group.rows.length})</h2>
                <Card className="overflow-hidden p-0">
                  <ul className="divide-y">
                    {group.rows.map((row) => {
                      const amount = phoneAmount(row, group.key);
                      return (
                        <li key={row.propertyId} className="flex items-center justify-between gap-3 px-4 py-3">
                          <div className="min-w-0 text-sm">
                            {market(row, group.key)}
                            {group.key === "due" && row.paid > 0 ? (
                              <p className="text-xs text-muted-foreground">
                                {t("marketOwnerRentPaidOf", { due: formatTaka(row.due), paid: formatTaka(row.paid) })}
                              </p>
                            ) : null}
                          </div>
                          <div className={cn("flex shrink-0 gap-2", group.key === "done" ? "items-center" : "flex-col items-end")}>
                            {amount === null ? null : <p className="font-mono font-semibold tabular-nums">{formatTaka(amount)}</p>}
                            {action(row, group.key)}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              </section>
            ))}
          </div>

          <Card className="hidden p-0 md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">{t("propertyLabel")}</TableHead>
                  <TableHead className="text-right">{t("marketOwnerRentDue")}</TableHead>
                  <TableHead className="text-right">{t("marketOwnerRentPaid")}</TableHead>
                  <TableHead className="text-right">{t("marketOwnerRentLeft")}</TableHead>
                  <TableHead className="w-44 pr-4" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {groups.map((group) => (
                  <Fragment key={group.key}>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableCell colSpan={5} className="pl-4 font-semibold">{groupTitle[group.key]} ({group.rows.length})</TableCell>
                    </TableRow>
                    {group.rows.map((row) => (
                      <TableRow key={row.propertyId}>
                        <TableCell className="py-3 pl-4 whitespace-normal">{market(row, group.key)}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{row.due > 0 ? formatTaka(row.due) : "—"}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{row.due > 0 ? formatTaka(row.paid) : "—"}</TableCell>
                        <TableCell className="text-right font-mono font-semibold tabular-nums">{row.due > 0 ? formatTaka(row.left) : "—"}</TableCell>
                        <TableCell className="pr-4 text-right">{action(row, group.key)}</TableCell>
                      </TableRow>
                    ))}
                  </Fragment>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell className="pl-4">{t("marketOwnerRentTotal")}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatTaka(totals.due)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatTaka(totals.paid)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatTaka(totals.left)}</TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}
