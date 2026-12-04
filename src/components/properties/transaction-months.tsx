import { getLocale, getTranslations } from "next-intl/server";
import { ChevronRight } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { formatTaka, monthLabel } from "@/lib/format";
import type { summarizeByMonth } from "@/lib/transaction-months";
import { cn } from "@/lib/utils";

export async function TransactionMonths({ months }: { months: ReturnType<typeof summarizeByMonth> }) {
  const [t, locale] = await Promise.all([getTranslations("Properties"), getLocale()]);
  if (!months.length) return <p className="py-8 text-center text-sm text-muted-foreground">{t("noTransactions")}</p>;

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">{t("pickMonth")}</p>
      <Card className="overflow-hidden p-0">
        <ul className="divide-y">
          {months.map(({ month, income, expense, net, count }) => (
            <li key={month}>
              <Link href={`/transactions?month=${month}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/60">
                <div className="grid min-w-0 flex-1 grid-cols-3 gap-x-3 gap-y-1 md:grid-cols-[1.4fr_1fr_1fr_1fr] md:items-center">
                  <p className="col-span-3 font-semibold md:col-span-1">
                    {monthLabel(month, locale)}
                    <span className="block text-xs font-normal text-muted-foreground max-md:ms-2 max-md:inline">{t("monthEntries", { count: String(count) })}</span>
                  </p>
                  {([
                    ["periodOperatingIncome", income, "text-success"],
                    ["periodOperatingExpense", expense, "text-destructive"],
                    ["periodOperatingNet", net, net < 0 ? "text-destructive" : ""],
                  ] as const).map(([label, amount, tone]) => (
                    <p key={label} className="text-xs text-muted-foreground md:text-end">
                      {t(label)}
                      <span className={cn("block text-sm font-semibold tabular-nums text-foreground", tone)}>{amount < 0 ? "−" : ""}{formatTaka(Math.abs(amount))}</span>
                    </p>
                  ))}
                </div>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
