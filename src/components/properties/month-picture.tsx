import type { ReactNode } from "react";
import type { getTranslations } from "next-intl/server";
import { ArrowDownToLine, ArrowUpFromLine, HandCoins, TrendingDown, TrendingUp, Wallet, type LucideIcon } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { formatTaka, monthLabel } from "@/lib/format";
import type { MonthStory } from "@/lib/month-story-data";
import { cn } from "@/lib/utils";

type Translate = Awaited<ReturnType<typeof getTranslations<"MonthStory">>>;

export const profitTone = (amount: number) => (amount > 0 ? "text-success" : amount < 0 ? "text-destructive" : undefined);
const minusTaka = (amount: number) => `${amount < 0 ? "− " : ""}${formatTaka(Math.abs(amount))}`;
const width = (part: number, whole: number) => ({ width: `${whole > 0 ? Math.max(1, Math.min(100, (part / whole) * 100)) : 0}%` });

function Block({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("report-block break-inside-avoid rounded-xl border bg-card p-4 sm:p-5", className)}>
      {title ? <h2 className="mb-2 break-after-avoid text-lg font-bold print:mb-1">{title}</h2> : null}
      {children}
    </section>
  );
}

// One name, one bar, one amount. On a phone the bar goes under the name.
function BarRow({ label, value, tone, href, children }: { label: string; value: string; tone?: string; href?: string; children: ReactNode }) {
  const layout = "grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 py-2 break-inside-avoid sm:grid-cols-[13rem_1fr_7.5rem] print:grid-cols-[13rem_1fr_7.5rem] print:py-1";
  const body = <>
    <span className="text-base font-medium">{label}</span>
    <span className={cn("text-end text-lg font-bold whitespace-nowrap tabular-nums sm:order-3 print:order-3 print:text-base", tone)}>{value}</span>
    <span aria-hidden className="col-span-2 block sm:order-2 sm:col-span-1 print:order-2 print:col-span-1">{children}</span>
  </>;
  return href ? <Link href={href} className={cn(layout, "-mx-2 rounded-lg px-2 hover:bg-muted/60 active:bg-muted/60")}>{body}</Link> : <div className={layout}>{body}</div>;
}

const Bar = ({ part, whole, color, className }: { part: number; whole: number; color: string; className?: string }) => (
  <span className={cn("block h-4", className)}><span className={cn("block h-full rounded-e", color)} style={width(part, whole)} /></span>
);

// Profit and loss of several rows. With a loss among them, loss runs left of the line and profit right.
function ProfitRows({ rows }: { rows: { key: string; label: string; profit: number; href?: string }[] }) {
  const biggest = Math.max(0, ...rows.map((row) => Math.abs(row.profit)));
  const anyLoss = rows.some((row) => row.profit < 0);
  return rows.map(({ key, label, profit, href }) => (
    <BarRow key={key} label={label} value={minusTaka(profit)} tone={profitTone(profit)} href={href}>
      <span className="flex h-4">
        {anyLoss ? <span className="flex flex-1 justify-end border-e border-foreground/50">{profit < 0 ? <span className="h-full rounded-s bg-destructive" style={width(-profit, biggest)} /> : null}</span> : null}
        <span className="flex-1">{profit > 0 ? <span className="block h-full rounded-e bg-success" style={width(profit, biggest)} /> : null}</span>
      </span>
    </BarRow>
  ));
}

function Tile({ icon: Icon, label, value, href, tone }: { icon: LucideIcon; label: string; value: string; href: string; tone?: string }) {
  return (
    <Link href={href} className="flex flex-col gap-1 rounded-xl border bg-card p-3 break-inside-avoid hover:bg-muted/60 sm:p-4 print:rounded-lg print:p-3">
      <span className="flex items-center gap-2 text-base font-medium"><Icon aria-hidden className={cn("size-5 shrink-0", tone)} />{label}</span>
      <span className="text-xl font-bold whitespace-nowrap tabular-nums sm:text-2xl print:text-xl">{value}</span>
    </Link>
  );
}

// The month as a picture: profit or loss, then bars. Almost no words, so it can be read at a
// glance. The month page and the owner's report both show it, so they always say the same.
export function MonthPicture({ story, t, locale, trend }: { story: MonthStory; t: Translate; locale: string; trend?: { month: string; profit: number }[] }) {
  const { month, income, expense, profit, cash, toGet, toPay, markets, rent } = story;
  const biggest = Math.max(income.total, expense.total);
  const biggestCost = Math.max(0, ...expense.lines.map((line) => line.amount));
  const Direction = profit < 0 ? TrendingDown : TrendingUp;
  const costHref = {
    landlordRent: `/market-owner-rent?month=${month}`, salary: `/employees/report?month=${month}`, bills: `/utility-bills/office?month=${month}`,
    repair: `/transactions/vouchers?month=${month}`, other: `/transactions/vouchers?month=${month}`,
  };
  const raised = rent.due > 0 ? Math.round((rent.settled / rent.due) * 100) : null;

  return (
    <div data-testid="month-picture" className="flex flex-col gap-4 print:gap-[5mm]">
      <Block>
        <div className="mb-3 flex items-center gap-3">
          <Direction aria-hidden className={cn("size-12 shrink-0", profitTone(profit))} />
          <p>
            <span className="block text-lg font-semibold">{t(profit < 0 ? "loss" : "profit")}</span>
            <span className={cn("block text-4xl leading-tight font-bold whitespace-nowrap tabular-nums sm:text-5xl print:text-5xl", profitTone(profit))}>{formatTaka(Math.abs(profit))}</span>
          </p>
        </div>
        <BarRow label={t("income")} value={formatTaka(income.total)}><Bar part={income.total} whole={biggest} color="bg-success" className="h-6" /></BarRow>
        <BarRow label={t("expense")} value={formatTaka(expense.total)}><Bar part={expense.total} whole={biggest} color="bg-destructive" className="h-6" /></BarRow>
      </Block>

      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-3 print:grid-cols-3">
        <Tile icon={Wallet} label={t(story.isCurrentMonth ? "hand" : "handEnd")} value={minusTaka(cash.closing)} href="/money" />
        <Tile icon={ArrowDownToLine} tone="text-success" label={t("toGet")} value={formatTaka(toGet.total)} href="/rent/arrears" />
        <Tile icon={ArrowUpFromLine} tone="text-destructive" label={t("toPay")} value={formatTaka(toPay.total)} href={`/market-owner-rent?month=${month}`} />
      </div>

      {raised !== null ? (
        <Block title={t("rentRaised")}>
          <Link href={`/rent/report?month=${month}`} className="flex items-center gap-4">
            <HandCoins aria-hidden className="size-7 shrink-0 text-success" />
            <span aria-hidden className="block h-6 flex-1 overflow-hidden rounded bg-muted print:outline print:outline-1 print:outline-border">
              <span className="block h-full bg-success" style={width(raised, 100)} />
            </span>
            <span className="text-2xl font-bold tabular-nums">{raised}%</span>
          </Link>
        </Block>
      ) : null}

      {expense.lines.length ? (
        <Block title={t("whereWent")}>
          {[...expense.lines].sort((a, b) => b.amount - a.amount).map((line) => (
            <BarRow key={line.key} label={t(`ex_${line.key}`)} value={formatTaka(line.amount)} href={costHref[line.key]}><Bar part={line.amount} whole={biggestCost} color="bg-destructive" /></BarRow>
          ))}
        </Block>
      ) : null}

      {trend && trend.length > 1 ? (
        <Block title={t("months")}>
          <ProfitRows rows={trend.map((point) => ({ key: point.month, label: monthLabel(point.month, locale), profit: point.profit }))} />
        </Block>
      ) : null}

      {/* Last, as it is the one part that can be long: many markets run on to the next sheet. */}
      {markets.length ? (
        <Block title={t("markets")} className={markets.length > 6 ? "print:break-inside-auto [&>*:nth-child(-n+3)]:break-after-avoid" : undefined}>
          <ProfitRows rows={markets.map((market) => ({
            key: market.id ?? "office", label: market.name ?? t("office"), profit: market.profit,
            href: market.id ? `/reports/market?month=${month}&market=${market.id}` : undefined,
          }))} />
        </Block>
      ) : null}
    </div>
  );
}
