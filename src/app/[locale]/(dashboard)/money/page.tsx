import { getLocale, getTranslations } from "next-intl/server";
import { ChevronRight, TriangleAlert } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { PageHeader } from "@/components/page-header";
import { SummaryCard } from "@/components/summary-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DeleteTransferButton, MoneyCountDialog, MoneyTransferDialog, SetPlaceButtons } from "@/components/properties/money-place-dialogs";
import { PLACE_ICONS, PLACE_LABELS } from "@/components/properties/money-place-style";
import { getCurrentUser } from "@/lib/auth/session";
import { formatDate, formatTaka } from "@/lib/format";
import { isMoneyPlace, type MoneyPlace } from "@/lib/money-places";
import { getMoneyCounts, getMoneyPlaces, getPlaceEntries, getUnplacedEntries } from "@/lib/money-places-data";
import { transactionTypeLabels } from "@/lib/transaction-type-labels";
import { cn } from "@/lib/utils";

const STEP = 50;
const COUNT_STEP = 10;

// Where the company's money is right now: cash box, bKash, Nagad, bank. Pick one to see what went in and out.
export default async function MoneyPage({ searchParams }: { searchParams: Promise<{ place?: string; show?: string; counts?: string }> }) {
  const { place: asked, show, counts: askedCounts } = await searchParams;
  const [t, locale, user] = await Promise.all([getTranslations("Properties"), getLocale(), getCurrentUser()]);
  const admin = user?.role === "ADMIN";
  // The two tables come with a one-off SQL file; until it has run the page says so instead of failing.
  const data = await getMoneyPlaces().catch((error: { code?: string }) => {
    if (error?.code === "P2021") return null;
    throw error;
  });
  if (!data) return <><PageHeader title={t("moneyTitle")} /><p className="py-8 text-sm text-muted-foreground">{t("moneyNotReady")}</p></>;

  const { places, since, unplaced } = data;
  const counted = places.filter((row) => row.count);
  const total = counted.reduce((sum, { count }) => sum + Math.round(count!.balance * 100), 0) / 100;
  const balances = Object.fromEntries(places.map(({ place, count }) => [place, count?.balance ?? null])) as Record<MoneyPlace, number | null>;
  const uncounted = places.filter((row) => !row.count).map(({ place }) => t(PLACE_LABELS[place]));

  const picked = isMoneyPlace(asked) ? asked : asked === "NONE" && since ? "NONE" : null;
  const limit = Math.min(Math.max(STEP, Math.trunc(Number(show)) || STEP), 5000);
  const list = picked === "NONE"
    ? { entries: await getUnplacedEntries(since!, limit), total: unplaced.count }
    : picked ? await getPlaceEntries(picked, limit) : null;
  const countLimit = Math.min(Math.max(COUNT_STEP, Math.trunc(Number(askedCounts)) || COUNT_STEP), 1000);
  const history = counted.length ? await getMoneyCounts(countLimit) : { counts: [], total: 0 };
  const when = new Intl.DateTimeFormat(locale === "bn" ? "bn-BD-u-nu-latn" : "en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" });

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5">
      <PageHeader title={t("moneyTitle")} subtitle={t("moneySubtitle")} actions={
        <>
          {counted.length ? <MoneyTransferDialog balances={balances} /> : null}
          <MoneyCountDialog balances={balances} first={!counted.length} />
        </>
      } />

      {counted.length ? (
        <SummaryCard label={t("moneyTotal")} value={formatTaka(total)} tone={total < 0 ? "destructive" : "default"}
          note={uncounted.length ? t("moneyUncounted", { places: uncounted.join(", ") }) : undefined} />
      ) : (
        <Card className="gap-1 p-4">
          <p className="font-semibold">{t("moneyStartTitle")}</p>
          <p className="text-sm text-muted-foreground">{t("moneyStartBody")}</p>
        </Card>
      )}

      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {places.map(({ place, count }) => {
          const Icon = PLACE_ICONS[place];
          return (
            <li key={place}>
              <Link href={`/money?place=${place}#money-entries`} aria-current={picked === place ? "true" : undefined}
                className={cn("flex h-full flex-col gap-3 rounded-xl border bg-card p-4 transition-colors hover:bg-muted/50", picked === place && "border-primary ring-1 ring-primary")}>
                <span className="flex items-center gap-2 text-sm font-medium">
                  <Icon className="size-4 text-muted-foreground" />{t(PLACE_LABELS[place])}
                  <ChevronRight className="ms-auto size-4 text-muted-foreground" />
                </span>
                {count ? (
                  <>
                    <span>
                      <span className={cn("block font-mono text-2xl font-bold tabular-nums", count.balance < 0 && "text-destructive")}>{formatTaka(count.balance)}</span>
                      <span className={cn("text-xs", count.balance < 0 ? "text-destructive" : "text-muted-foreground")}>{t(count.balance < 0 ? "moneyBelowZero" : "moneyNow")}</span>
                    </span>
                    <span className="mt-auto grid grid-cols-1 gap-1 border-t pt-3 text-sm">
                      {([
                        [t("moneyCounted"), formatTaka(count.counted), ""],
                        [t("moneyIn"), count.incoming ? `+${formatTaka(count.incoming)}` : formatTaka(0), count.incoming ? "text-success" : ""],
                        [t("moneyOut"), count.outgoing ? `−${formatTaka(count.outgoing)}` : formatTaka(0), count.outgoing ? "text-destructive" : ""],
                      ] as const).map(([label, value, tone]) => (
                        <span key={label} className="flex justify-between gap-3"><span className="text-muted-foreground">{label}</span><span className={cn("font-medium tabular-nums", tone)}>{value}</span></span>
                      ))}
                      <span className="mt-1 text-xs text-muted-foreground">{t("moneyCountedOn", { date: formatDate(count.createdAt, locale) })}</span>
                    </span>
                  </>
                ) : <span className="text-sm text-muted-foreground">{t("moneyNotCounted")}</span>}
              </Link>
            </li>
          );
        })}
      </ul>

      {unplaced.count ? (
        <Link href="/money?place=NONE#money-entries" className={cn("flex items-center gap-3 rounded-xl border border-warning/40 bg-warning/5 px-4 py-3 text-sm hover:bg-warning/10", picked === "NONE" && "ring-1 ring-warning")}>
          <TriangleAlert className="size-4 shrink-0 text-warning" />
          <span className="min-w-0 flex-1">
            <strong className="font-semibold">{t("moneyUnplaced", { count: String(unplaced.count) })}</strong>
            <span className="block text-muted-foreground">{t("moneyUnplacedHint", { incoming: formatTaka(unplaced.incoming), outgoing: formatTaka(unplaced.outgoing) })}</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
        </Link>
      ) : null}

      {history.counts.length ? (
        <section aria-labelledby="money-counts" className="grid gap-2">
          <div>
            <h2 id="money-counts" className="scroll-mt-20 text-lg font-semibold">{t("moneyCounts")}</h2>
            <p className="text-sm text-muted-foreground">{t("moneyCountsHint")}</p>
          </div>
          <Card className="overflow-hidden p-0">
            <ul className="divide-y">
              {history.counts.map((row) => (
                <li key={row.id} className="grid gap-0.5 px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <p className="min-w-0 font-medium">{t(PLACE_LABELS[row.place])}{row.by ? <span className="font-normal text-muted-foreground"> · {t("moneyCountBy", { name: row.by })}</span> : null}</p>
                    <p className={cn("shrink-0 font-semibold tabular-nums", row.gap == null ? "text-muted-foreground" : row.gap === 0 ? "text-success" : "text-destructive")}>
                      {row.gap == null ? t("moneyCountStart") : row.gap === 0 ? t("moneyCountOk")
                        : t(row.gap > 0 ? "moneyCountOver" : "moneyCountShort", { amount: formatTaka(Math.abs(row.gap)) })}
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground tabular-nums">
                    <p>{when.format(row.createdAt)}</p>
                    <p>
                      {row.expected == null ? t("moneyCountFound", { amount: formatTaka(row.counted) })
                        : t("moneyCountFoundOf", { amount: formatTaka(row.counted), expected: formatTaka(row.expected) })}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          {history.total > countLimit ? (
            <Button variant="outline" className="justify-self-center" render={<Link href={`/money?${picked ? `place=${picked}&` : ""}counts=${countLimit + COUNT_STEP * 2}`} scroll={false} />} nativeButton={false}>
              {t("moneyMoreEntries", { count: String(history.total - countLimit) })}
            </Button>
          ) : null}
        </section>
      ) : null}

      {picked && list ? (
        <section aria-labelledby="money-entries" className="grid gap-2">
          <h2 id="money-entries" className="scroll-mt-20 text-lg font-semibold">{picked === "NONE" ? t("moneyUnplacedTitle") : t("moneyEntries", { place: t(PLACE_LABELS[picked]) })}</h2>
          {list.entries.length ? (
            <Card className="overflow-hidden p-0">
              <ul className="divide-y">
                {list.entries.map((entry) => {
                  const other = "other" in entry && entry.other ? t(PLACE_LABELS[entry.other as MoneyPlace]) : "";
                  const title = entry.type === null
                    ? t(entry.amount > 0 ? "moneyMovedFrom" : "moneyMovedTo", { place: other })
                    : t(entry.type === "SERVICE_TAX" ? "utilityTypeServiceTax" : transactionTypeLabels[entry.type] ?? "expenseTypeOther");
                  const amount = `${entry.amount > 0 ? "+" : "−"}${formatTaka(Math.abs(entry.amount))}`;
                  return (
                    <li key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{title}{entry.who ? <span className="font-normal text-muted-foreground"> · {entry.who}</span> : null}</p>
                        <p className="text-xs text-muted-foreground">{[formatDate(entry.date, locale), entry.notes].filter(Boolean).join(" · ")}</p>
                      </div>
                      <div className="text-right tabular-nums">
                        <p className={cn("text-sm font-semibold", entry.amount > 0 ? "text-success" : "text-destructive")}>{amount}</p>
                        {entry.balance != null ? <p className="text-xs text-muted-foreground">{t("moneyAfter", { amount: formatTaka(entry.balance) })}</p> : null}
                      </div>
                      {admin && entry.kind === "move" ? <DeleteTransferButton id={entry.id} detail={`${title} · ${amount}`} /> : null}
                      {admin && picked === "NONE" ? <div className="basis-full"><SetPlaceButtons id={entry.id} /></div> : null}
                    </li>
                  );
                })}
              </ul>
            </Card>
          ) : <p className="py-6 text-center text-sm text-muted-foreground">{t("noTransactions")}</p>}
          {list.total > list.entries.length ? (
            <Button variant="outline" className="justify-self-center" render={<Link href={`/money?place=${picked}&show=${limit + STEP}`} scroll={false} />} nativeButton={false}>
              {t("moneyMoreEntries", { count: String(list.total - list.entries.length) })}
            </Button>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
