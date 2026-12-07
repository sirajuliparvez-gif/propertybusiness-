"use client";

import { useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { LoaderCircle } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { monthLabel } from "@/lib/format";
import { latestMonthOfYear, monthsOfYear } from "@/lib/dashboard-period";

// Year first, then that year's months: the list stays twelve long, and older years
// stay reachable instead of falling off a rolling twelve-month list.
export function DashboardMonthPicker({ month, currentMonth, years }: {
  month: string;
  currentMonth: string;
  // Every year with data, newest first.
  years: number[];
}) {
  const locale = useLocale();
  const t = useTranslations("Dashboard");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const year = Number(month.slice(0, 4));
  const go = (next: string) => startTransition(() => router.push(`/?month=${next}`, { scroll: false }));
  const yearLabel = (value: number) =>
    new Intl.NumberFormat(locale === "bn" ? "bn-BD-u-nu-latn" : "en-US", { useGrouping: false }).format(value);
  const selectClass =
    "h-10 rounded-lg border bg-card px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-wait disabled:opacity-60";

  return (
    <div className="flex items-center gap-2" aria-busy={pending}>
      <label className="sr-only" htmlFor="dashboard-year">{t("dashboardYearLabel")}</label>
      <select id="dashboard-year" value={year} disabled={pending} className={selectClass}
        onChange={(event) => go(latestMonthOfYear(Number(event.target.value), currentMonth))}>
        {[...new Set([year, ...years])].sort((a, b) => b - a).map((value) => (
          <option key={value} value={value}>{yearLabel(value)}</option>
        ))}
      </select>
      <label className="sr-only" htmlFor="dashboard-month">{t("dashboardMonthLabel")}</label>
      <select id="dashboard-month" value={month} disabled={pending} className={selectClass}
        onChange={(event) => go(event.target.value)}>
        {monthsOfYear(year, currentMonth).map((value) => (
          <option key={value} value={value}>{monthLabel(value, locale)}</option>
        ))}
      </select>
      {pending ? <LoaderCircle className="size-4 animate-spin text-muted-foreground" aria-hidden="true" /> : null}
    </div>
  );
}
