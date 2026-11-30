"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { useBillSession } from "@/components/properties/bill-form-session";
import { monthLabel } from "@/lib/format";

export function InvoiceMonthSelect({
  leaseId,
  months,
  selectedMonth,
  basePath,
  tenantScope = false,
  embedded = false,
  action,
  minMonth,
  maxMonth,
}: {
  leaseId: string;
  months: string[];
  selectedMonth: string;
  // Defaults to the tenant invoice; the salary slip passes its own route.
  basePath?: string;
  tenantScope?: boolean;
  embedded?: boolean;
  action?: "receive" | "print";
  minMonth?: string;
  maxMonth?: string;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const router = useRouter();
  const session = useBillSession();

  function changeMonth(value: string | null) {
    if (!value || value === selectedMonth || (minMonth && value < minMonth) || (maxMonth && value > maxMonth)) return;
    const query = new URLSearchParams({ month: value });
    if (tenantScope) query.set("tenant", "1");
    if (embedded) query.set("embed", "1");
    if (action) query.set(action, "1");
    const href = `${basePath ?? `/tenants/${leaseId}/invoice`}?${query}`;
    if (session) session.navigate(href);
    else router.push(href);
  }

  if (embedded) {
    return <form className="flex items-center gap-2 print:hidden" onSubmit={(event) => {
      event.preventDefault();
      const value = new FormData(event.currentTarget).get("month");
      if (typeof value === "string") { session?.setRequestedMonth(value); changeMonth(value); }
    }}>
      {/* A list of months in the page's language; the browser's month box showed "December 2026". */}
      <select key={selectedMonth} className="h-8 w-44 rounded-lg border bg-background px-2 text-sm" name="month" required
        aria-label={t("selectInvoiceMonth")} defaultValue={selectedMonth}
        disabled={session?.loading}
        onChange={(event) => session?.setRequestedMonth(event.currentTarget.value)}>
        {monthChoices(months, selectedMonth, minMonth, maxMonth).map((month) => (
          <option key={month} value={month}>{monthLabel(month, locale)}</option>
        ))}
      </select>
      <Button type="submit" size="sm" variant="outline" disabled={session?.loading}>{t("invoiceOpenMonth")}</Button>
    </form>;
  }

  return (
    <div className="print:hidden">
      <Select
        value={selectedMonth}
        onValueChange={changeMonth}
        items={months.map((m) => ({ value: m, label: monthLabel(m, locale) }))}
      >
        <SelectTrigger className="w-48" aria-label={t("selectInvoiceMonth")}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {months.map((m) => (
            <SelectItem key={m} value={m}>
              {monthLabel(m, locale)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

// Every month between the allowed bounds (newest first, at most five years), or the
// months given when no bounds are set; the selected month is always included.
function monthChoices(months: string[], selected: string, min?: string, max?: string) {
  const step = (month: string, delta: number) => {
    const [year, number] = month.split("-").map(Number);
    const date = new Date(year, number - 1 + delta, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  };
  const list = new Set([selected, ...months]);
  if (min || max) {
    let cursor = max ?? [...list].sort().at(-1)!;
    const floor = min ?? step(cursor, -59);
    for (let i = 0; i < 60 && cursor >= floor; i++, cursor = step(cursor, -1)) list.add(cursor);
  }
  return [...list].filter((month) => (!min || month >= min) && (!max || month <= max) || month === selected).sort().reverse();
}
