import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { PageHeader } from "@/components/page-header";
import { OwnerRentTimingDialog } from "@/components/properties/owner-rent-timing-dialog";
import { RecordOwnerRentPaymentDialog } from "@/components/properties/record-owner-rent-payment-dialog";
import { ReversePaymentButton } from "@/components/properties/reverse-payment-button";
import { SummaryCard } from "@/components/summary-card";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getCurrentUser } from "@/lib/auth/session";
import { dhakaMonthKey, dhakaNow } from "@/lib/dhaka-time";
import { formatDate, formatTaka, monthLabel } from "@/lib/format";
import { getMarketOwnerHistory, type MarketOwnerHistory } from "@/lib/market-owner-rent-data";
import { paymentMethodLabel } from "@/lib/payment-method";
import { cn } from "@/lib/utils";

type Month = MarketOwnerHistory["months"][number];

// Every payment made to one market's owner, month by month: when, how much, how, and what was left after it.
export default async function MarketOwnerRentHistoryPage({ params }: { params: Promise<{ propertyId: string }> }) {
  const { propertyId } = await params;
  const [t, locale, user, data] = await Promise.all([
    getTranslations("Properties"), getLocale(), getCurrentUser(), getMarketOwnerHistory(propertyId),
  ]);
  if (!data) notFound();
  const admin = user?.role === "ADMIN";

  const status = (month: Month) => {
    if (!month.tracked) return <Badge variant="outline">{t("ownerRentHistoryEarly")}</Badge>;
    if (month.due <= 0) return <Badge variant="outline">{t("marketOwnerRentNotSet")}</Badge>;
    if (month.left <= 0) return <Badge className="border-transparent bg-success/15 text-success">{t("marketOwnerRentDone")}</Badge>;
    if (month.notDueYet) return <Badge variant="outline">{t("ownerRentHistoryNotDueYet")}</Badge>;
    return <Badge className="border-transparent bg-destructive/10 text-destructive">{t("marketOwnerRentLeft")} {formatTaka(month.left)}</Badge>;
  };
  const reverse = (month: Month, step: Month["steps"][number]) => admin && step.canReverse ? (
    <ReversePaymentButton transactionId={step.id} kind="ownerRent" compact
      detail={`${data.marketName} · ${monthLabel(month.month, locale)}: ${formatTaka(step.amount)}`} />
  ) : null;
  const how = (step: Month["steps"][number]) =>
    [step.method ? paymentMethodLabel(t, step.method) : null, step.unitLabel, step.notes].filter(Boolean).join(" · ") || "—";

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5">
      <Link href="/market-owner-rent" className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground max-md:py-1">
        <ArrowLeft className="size-4" />{t("ownerRentHistoryBack")}
      </Link>
      <PageHeader
        title={data.marketName}
        subtitle={[t("ownerRentHistoryTitle"), data.ownerName].filter(Boolean).join(" · ")}
        actions={<RecordOwnerRentPaymentDialog propertyId={data.propertyId} marketName={data.marketName}
          owedMonths={data.owedMonths} defaultMonth={data.rentMonth} prominent />}
      />

      <SummaryCard
        label={t("ownerRentHistoryLeft")}
        value={formatTaka(data.leftTotal)}
        tone={data.leftTotal > 0 ? "destructive" : "default"}
        note={<OwnerRentTimingDialog propertyId={data.propertyId} marketName={data.marketName}
          monthsBehind={data.monthsBehind} month={dhakaMonthKey(dhakaNow())} />}
        items={[
          { label: t("ownerRentHistoryPaidTotal"), value: formatTaka(data.paidTotal), tone: "success" },
          { label: t("ownerRentHistoryTimes"), value: String(data.paidTimes) },
          { label: t("ownerRentHistoryLast"), value: data.lastPaid ? formatDate(data.lastPaid.date, locale) : t("ownerRentHistoryNever") },
        ]}
      />

      {data.months.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("ownerRentHistoryEmpty")}</p>
      ) : data.months.map((month) => (
        <Card key={month.month} className="gap-0 overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b bg-muted/40 px-4 py-3">
            <h2 className="font-semibold">{t("ownerRentOfMonth", { month: monthLabel(month.month, locale) })}</h2>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums">
              {month.tracked && month.due > 0 ? <span className="text-muted-foreground">{t("marketOwnerRentPaidOf", { due: formatTaka(month.due), paid: formatTaka(month.paid) })}</span> : null}
              {status(month)}
            </div>
          </div>
          {month.withoutEntry > 0 ? <p className="px-4 pt-3 text-sm text-muted-foreground">{t("ownerRentHistoryNoEntry", { amount: formatTaka(month.withoutEntry) })}</p> : null}
          {month.steps.length === 0 ? (
            month.withoutEntry > 0 ? <div className="h-3" /> : <p className="px-4 py-3 text-sm text-muted-foreground">{t("ownerRentHistoryNoPayment")}</p>
          ) : (
            <>
              <ol className="divide-y md:hidden">
                {month.steps.map((step) => (
                  <li key={step.id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">{step.number}. {formatDate(step.date, locale)}</p>
                      <p className="text-xs text-muted-foreground">{how(step)}</p>
                      {step.by ? <p className="text-xs text-muted-foreground">{t("ownerRentHistoryBy")}: {step.by}</p> : null}
                      {month.tracked ? <p className="text-xs text-muted-foreground tabular-nums">{t("ownerRentHistoryLeftAfter")}: {formatTaka(step.leftAfter)}</p> : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="font-mono font-semibold tabular-nums">{formatTaka(step.amount)}</span>
                      {reverse(month, step)}
                    </div>
                  </li>
                ))}
              </ol>
              <Table className="max-md:hidden">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 pl-4">#</TableHead>
                    <TableHead>{t("ownerRentHistoryDate")}</TableHead>
                    <TableHead className="text-right">{t("amount")}</TableHead>
                    <TableHead>{t("paymentMethod")}</TableHead>
                    <TableHead>{t("ownerRentHistoryBy")}</TableHead>
                    <TableHead className="text-right">{t("ownerRentHistoryLeftAfter")}</TableHead>
                    <TableHead className="w-12 pr-4" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {month.steps.map((step) => (
                    <TableRow key={step.id}>
                      <TableCell className="pl-4 text-muted-foreground tabular-nums">{step.number}</TableCell>
                      <TableCell>{formatDate(step.date, locale)}</TableCell>
                      <TableCell className="text-right font-mono font-semibold tabular-nums">{formatTaka(step.amount)}</TableCell>
                      <TableCell className="whitespace-normal text-muted-foreground">{how(step)}</TableCell>
                      <TableCell className="text-muted-foreground">{step.by ?? "—"}</TableCell>
                      <TableCell className={cn("text-right font-mono tabular-nums", month.tracked && step.leftAfter === 0 && "text-success")}>
                        {month.tracked ? formatTaka(step.leftAfter) : "—"}
                      </TableCell>
                      <TableCell className="pr-4 text-right">{reverse(month, step)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          )}
        </Card>
      ))}
    </div>
  );
}
