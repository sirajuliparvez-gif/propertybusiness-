import { getLocale, getTranslations } from "next-intl/server";
import { columnAmounts, joinEqualMonths, rentColumns, type RentColumn, type RentGridMarket, type RentGridRow } from "@/lib/owner-month-report";
import { LEDGER_START_MONTH } from "@/lib/rent-ledger";
import { reportAmount, reportDigits, reportMonthName } from "@/lib/report-format";
import { cn } from "@/lib/utils";

// Shops down, months across, one amount in each box. On a phone the months go under the name.
export async function RentMonthGrid({ markets, month, amountLabel, compact = false }: {
  markets: RentGridMarket[];
  month: string;
  // What the market's total is: "owes 1,000" or "paid 1,000".
  amountLabel: (amount: string) => string;
  // Tighter rows on paper, for the longer list.
  compact?: boolean;
}) {
  const [t, locale] = await Promise.all([getTranslations("RentMonths"), getLocale()]);
  const money = (amount: number) => reportAmount(amount, locale);
  const name = (key: string) => reportMonthName(key, locale, month.slice(0, 4));
  const span = (from: string, to: string) => (from === to ? name(from) : t("monthRange", { from: name(from), to: name(to) }));
  const head = (column: RentColumn) => (column.month ? reportMonthName(column.month, locale, column.month.slice(0, 4)) : t(column.key === "later" ? "later" : "earlier"));
  const cell = (row: RentGridRow, column: RentColumn) => {
    const groups = joinEqualMonths(columnAmounts(row, column, month));
    return groups.map((group) => (
      <span key={group.from} className="block">
        {/* The heading already names a single month. */}
        {column.month ? null : <span className="block text-xs leading-tight whitespace-normal text-muted-foreground print:text-[9pt]">{span(group.from, group.to)}</span>}
        {money(group.amount)}
      </span>
    ));
  };
  const heading = "py-1 text-end text-sm font-semibold text-muted-foreground print:py-[0.8mm] print:text-[10.5pt]";
  const pad = cn("py-2", compact ? "print:py-[0.3mm]" : "print:py-[0.5mm]");
  const box = cn(pad, "text-end align-middle whitespace-nowrap tabular-nums");

  return markets.map((market) => {
    const columns = rentColumns(market.rows, month, LEDGER_START_MONTH);
    // The name runs on over the first months, so a long one stays on one line.
    const title = (nameSpan: number, amountSpan: number) => <>
      <th scope="colgroup" colSpan={nameSpan} className="pe-3 text-start">{market.name}</th>
      <th scope="colgroup" colSpan={amountSpan} className="text-end align-bottom whitespace-nowrap">{amountLabel(money(market.total))}</th>
    </>;
    const titleRow = "text-base leading-snug font-bold sm:text-lg text-primary print:text-[13.5pt]";
    return (
      <table key={market.id} className={cn("mt-6 w-full table-fixed text-base leading-snug print:text-[11.2pt] print:leading-[1.33]", compact ? "print:mt-[4mm]" : "print:mt-[5mm]")}>
        <colgroup>
          <col className="w-16 sm:w-20 print:w-[20mm]" />
          <col />
          {columns.map((column) => <col key={`${column.key}${column.month}`} className={cn("hidden sm:table-column print:table-column", columns.length > 4 ? "sm:w-24 print:w-[18.5mm]" : "sm:w-28 print:w-[20.5mm]")} />)}
          <col className="w-28 print:w-[23mm]" />
        </colgroup>
        <thead>
          <tr className={cn(titleRow, "sm:hidden print:hidden")}>{title(2, 1)}</tr>
          <tr className={cn(titleRow, "hidden sm:table-row print:table-row")}>{title(columns.length + 1, 2)}</tr>
          <tr className="border-b border-foreground">
            <th scope="col" className={cn(heading, "text-start")}>{t("shop")}</th>
            <th scope="col" className={cn(heading, "text-start")}>{t("tenant")}</th>
            {columns.map((column) => <th key={`${column.key}${column.month}`} scope="col" className={cn(heading, "hidden sm:table-cell print:table-cell")}>{head(column)}</th>)}
            <th scope="col" className={heading}>{t("sum")}</th>
          </tr>
        </thead>
        <tbody>
          {market.rows.map((row) => (
            <tr key={row.leaseId} className="border-b border-border">
              <td className={cn(pad, "pe-2 align-middle break-words")}>{reportDigits(row.unit, locale)}</td>
              <th scope="row" className={cn(pad, "pe-2 text-start align-middle font-normal break-words")}>
                {row.tenant}{row.left ? <span className="whitespace-nowrap"> ({t("left")})</span> : null}
                <span className="mt-1 block space-y-0.5 text-sm text-muted-foreground sm:hidden print:hidden">
                  {row.months.map((entry) => (
                    <span key={entry.month} className="flex justify-between gap-2">
                      <span>{name(entry.month)}</span>
                      {/* A single month's amount is the total beside it. */}
                      {row.months.length > 1 ? <span className="tabular-nums">{money(entry.amount)}</span> : null}
                    </span>
                  ))}
                </span>
              </th>
              {columns.map((column) => <td key={`${column.key}${column.month}`} className={cn(box, "hidden sm:table-cell print:table-cell")}>{cell(row, column)}</td>)}
              <td className={cn(box, "font-bold")}>{money(row.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  });
}
