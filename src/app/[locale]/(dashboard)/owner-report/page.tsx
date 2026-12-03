import { getLocale, getTranslations } from "next-intl/server";
import { InvoiceHeader } from "@/components/invoice-header";
import { InvoicePrintButton } from "@/components/properties/invoice-print-button";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { formatDate, formatTaka, monthLabel } from "@/lib/format";
import { OWNER_EXPENSE_KEYS, OWNER_INCOME_KEYS, OWNER_OUTSIDE_KEYS } from "@/lib/owner-report";
import { getOwnerReport } from "@/lib/owner-report-data";
import { cn } from "@/lib/utils";

const TOP_OWING = 10;

// A loss reads "−৳800", not "৳-800".
const signed = (amount: number) => (amount < 0 ? `−${formatTaka(-amount)}` : formatTaka(amount));

export default async function OwnerReportPage({ searchParams }: { searchParams: Promise<{ month?: string; view?: string }> }) {
  // The business's own figures: for the owner (admin) only.
  await requireAdmin();
  const { month, view } = await searchParams;
  const detail = view === "detail";
  const [report, t, nav, locale] = await Promise.all([getOwnerReport(month), getTranslations("OwnerReport"), getTranslations("Nav"), getLocale()]);
  const name = monthLabel(report.month, locale);
  const won = report.profit >= 0;
  const change = report.previousProfit === null ? null : Math.round((report.profit - report.previousProfit) * 100) / 100;
  const income = OWNER_INCOME_KEYS.filter((key) => report.income[key] !== 0).map((key) => ({ label: t(`in_${key}`), amount: report.income[key] }));
  const expense = OWNER_EXPENSE_KEYS.filter((key) => report.expense[key] !== 0).map((key) => ({ label: t(`ex_${key}`), amount: report.expense[key] }));
  const outside = OWNER_OUTSIDE_KEYS.filter((key) => report.outside[key] !== 0).map((key) => ({ label: t(`out_${key}`), amount: report.outside[key] }));
  const raised = report.rent.due > 0 ? Math.round((report.rent.settled / report.rent.due) * 100) : 0;
  const biggest = Math.max(1, ...report.trend.map((point) => Math.abs(point.profit)));
  const owingActive = report.topOwing.reduce((sum, row) => sum + row.amount, 0);
  const owingFormer = Math.round((report.outstanding.rent - owingActive) * 100) / 100;

  const breakdown = (title: string, rows: { label: string; amount: number }[], total: number, empty: string, tone: string, share: boolean) => (
    <section className="break-inside-avoid rounded-lg border">
      <h2 className="border-b bg-muted/60 px-3 py-2 text-base font-semibold">{title}</h2>
      {rows.length ? (
        <table className="w-full text-sm">
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-b">
                <th scope="row" className="px-3 py-1.5 text-start font-normal">{row.label}</th>
                {share ? <td className="px-2 py-1.5 text-end text-xs text-muted-foreground tabular-nums">{total ? Math.round((row.amount / total) * 100) : 0}%</td> : null}
                <td className="whitespace-nowrap px-3 py-1.5 text-end tabular-nums">{formatTaka(row.amount)}</td>
              </tr>
            ))}
            <tr>
              <th scope="row" className="px-3 py-2 text-start font-semibold">{t("total")}</th>
              {share ? <td /> : null}
              <td className={cn("whitespace-nowrap px-3 py-2 text-end font-semibold tabular-nums", tone)}>{formatTaka(total)}</td>
            </tr>
          </tbody>
        </table>
      ) : <p className="px-3 py-3 text-sm text-muted-foreground">{empty}</p>}
    </section>
  );

  const money = (amount: number) => (amount ? formatTaka(amount) : "—");
  const columns = ["due", "settled", "remaining", "olderDue", "billDue", "received"] as const;
  // Money still owed stands out in red.
  const owed = (column: (typeof columns)[number], amount: number) =>
    (column === "remaining" || column === "olderDue" || column === "billDue") && amount > 0 ? "font-semibold text-destructive" : undefined;

  const query = (next: "short" | "detail") => `/owner-report?month=${report.month}${next === "detail" ? "&view=detail" : ""}`;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div className="flex flex-col gap-3 print:hidden">
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1.5">
            {(["short", "detail"] as const).map((key) => (
              <Button key={key} variant={(key === "detail") === detail ? "default" : "outline"} nativeButton={false}
                render={<Link href={query(key)} aria-current={(key === "detail") === detail ? "page" : undefined} />}>
                {t(key)}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <form className="flex items-center gap-1.5">
              {detail ? <input type="hidden" name="view" value="detail" /> : null}
              <select key={report.month} name="month" defaultValue={report.month} aria-label={t("month")}
                className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                {report.monthOptions.map((option) => <option key={option} value={option}>{monthLabel(option, locale)}</option>)}
              </select>
              <Button type="submit" variant="outline">{t("show")}</Button>
            </form>
            <InvoicePrintButton />
          </div>
        </div>
      </div>

      <article data-testid="owner-report" className="print-invoice-a4 space-y-4 rounded-lg border bg-card p-4 sm:p-6 print:border-0 print:p-0">
        <InvoiceHeader brand={nav("brand")} title={`${t("title")} · ${t(detail ? "detail" : "short")}`}>
          <p className="text-sm text-muted-foreground">{name} · {formatDate(new Date(), locale)}</p>
        </InvoiceHeader>
        {report.isCurrentMonth ? <p className="text-sm text-muted-foreground">{t("running")}</p> : null}

        {/* The one number the owner is looking for, then the sum that makes it. */}
        <section className={cn("rounded-xl border-2 px-4 py-4 text-center", won ? "border-success bg-success/10" : "border-destructive bg-destructive/10")}>
          <p className="text-base font-semibold">{name} · {t(won ? "profit" : "loss")}</p>
          <p className={cn("text-4xl font-bold tabular-nums sm:text-5xl", won ? "text-success" : "text-destructive")}>{formatTaka(Math.abs(report.profit))}</p>
          {change === null ? null : (
            <p className="text-sm text-muted-foreground">
              {change === 0 ? t("same") : t(change > 0 ? "better" : "worse", { amount: formatTaka(Math.abs(change)) })}
            </p>
          )}
        </section>
        <dl className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-center">
          <div className="rounded-lg border px-2 py-3">
            <dt className="text-sm text-muted-foreground">{t("income")}</dt>
            <dd className="text-2xl font-bold text-success tabular-nums">{formatTaka(report.incomeTotal)}</dd>
          </div>
          <span aria-hidden="true" className="text-2xl font-bold">−</span>
          <div className="rounded-lg border px-2 py-3">
            <dt className="text-sm text-muted-foreground">{t("expense")}</dt>
            <dd className="text-2xl font-bold text-destructive tabular-nums">{formatTaka(report.expenseTotal)}</dd>
          </div>
        </dl>

        <div className="grid gap-3 sm:grid-cols-2">
          {breakdown(t("incomeFrom"), income, report.incomeTotal, t("nothingIn"), "text-success", detail)}
          {breakdown(t("expenseOn"), expense, report.expenseTotal, t("nothingOut"), "text-destructive", detail)}
        </div>

        <dl className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border px-3 py-2">
            <dt className="text-xs text-muted-foreground">{t("rentRaised", { month: name })}</dt>
            <dd className="text-xl font-bold tabular-nums">{raised}%</dd>
            <dd className="text-xs text-muted-foreground tabular-nums">{t("rentOf", { settled: formatTaka(report.rent.settled), due: formatTaka(report.rent.due) })}</dd>
          </div>
          <div className="rounded-lg border px-3 py-2">
            <dt className="text-xs text-muted-foreground">{t("pastDue")}</dt>
            <dd className={cn("text-xl font-bold tabular-nums", report.outstanding.rent > 0 && "text-destructive")}>{formatTaka(report.outstanding.rent)}</dd>
          </div>
          <div className="rounded-lg border px-3 py-2">
            <dt className="text-xs text-muted-foreground">{t("taken")}</dt>
            <dd className="text-xl font-bold tabular-nums">{formatTaka(report.outside.withdrawal)}</dd>
            <dd className="text-xs text-muted-foreground">{t("takenNote")}</dd>
          </div>
        </dl>

        {detail ? (
          <>
            <section className="break-inside-avoid overflow-x-auto rounded-lg border">
              <h2 className="border-b bg-muted/60 px-3 py-2 text-base font-semibold">{t("markets")}</h2>
              {report.markets.length ? (
                <table className="w-full text-sm">
                  <thead><tr className="border-b text-muted-foreground">
                    <th scope="col" className="px-3 py-1.5 text-start font-medium">{t("market")}</th>
                    <th scope="col" className="px-3 py-1.5 text-end font-medium">{t("income")}</th>
                    <th scope="col" className="px-3 py-1.5 text-end font-medium">{t("expense")}</th>
                    <th scope="col" className="px-3 py-1.5 text-end font-medium">{t("profit")}</th>
                  </tr></thead>
                  <tbody>
                    {report.markets.map((market) => (
                      <tr key={market.id ?? "office"} className="border-b">
                        <th scope="row" className="px-3 py-1.5 text-start font-normal">{market.name ?? t("office")}</th>
                        <td className="whitespace-nowrap px-3 py-1.5 text-end tabular-nums">{formatTaka(market.income)}</td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-end tabular-nums">{formatTaka(market.expense)}</td>
                        <td className={cn("whitespace-nowrap px-3 py-1.5 text-end font-semibold tabular-nums", market.profit < 0 ? "text-destructive" : "text-success")}>{signed(market.profit)}</td>
                      </tr>
                    ))}
                    <tr>
                      <th scope="row" className="px-3 py-2 text-start font-semibold">{t("total")}</th>
                      <td className="whitespace-nowrap px-3 py-2 text-end font-semibold tabular-nums">{formatTaka(report.incomeTotal)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-end font-semibold tabular-nums">{formatTaka(report.expenseTotal)}</td>
                      <td className={cn("whitespace-nowrap px-3 py-2 text-end font-bold tabular-nums", won ? "text-success" : "text-destructive")}>{signed(report.profit)}</td>
                    </tr>
                  </tbody>
                </table>
              ) : <p className="px-3 py-3 text-sm text-muted-foreground">{t("nothingIn")}</p>}
            </section>

            {/* Then each market in full: every shop of the month, and what was spent there. */}
            {report.marketDetails.length ? (
              <div className="space-y-1">
                <h2 className="text-lg font-bold">{t("shopReport", { month: name })}</h2>
                <p className="text-xs text-muted-foreground">{t("shopHelp")}</p>
              </div>
            ) : null}
            {report.marketDetails.map((market) => (
              <section key={market.id ?? "office"} className="rounded-lg border">
                <h3 className="flex break-after-avoid flex-wrap items-center justify-between gap-2 border-b bg-muted/60 px-3 py-2 text-base font-semibold">
                  <span>{market.name ?? t("office")}</span>
                  <span className={cn("tabular-nums", market.profit < 0 ? "text-destructive" : "text-success")}>
                    {t(market.profit < 0 ? "loss" : "profit")} {formatTaka(Math.abs(market.profit))}
                  </span>
                </h3>
                {market.shops.length ? (
                  <>
                  {/* A phone is too narrow for seven columns: one block per shop, only the amounts it has. */}
                  <ul className="sm:hidden print:hidden">
                    {[...market.shops, { key: "total", unit: t("total"), tenant: "", noRent: false, left: false, ...market.totals }].map((shop) => (
                      <li key={shop.key} className={cn("border-b px-3 py-2 text-sm", shop.key === "total" && "bg-muted/30")}>
                        <p>
                          <span className="font-semibold">{shop.unit}</span>
                          {shop.tenant === "" ? null : <>{" · "}{shop.tenant ?? <span className="text-muted-foreground">{t("vacant")}</span>}</>}
                          {shop.left ? <span className="text-muted-foreground"> ({t("left")})</span> : null}
                        </p>
                        <dl className="grid grid-cols-3 gap-x-2 text-xs">
                          {columns.filter((column) => shop[column] !== 0).map((column) => (
                            <div key={column}>
                              <dt className="text-muted-foreground">{t(`col_${column}`)}</dt>
                              <dd className={cn("tabular-nums", owed(column, shop[column]))}>{formatTaka(shop[column])}</dd>
                            </div>
                          ))}
                        </dl>
                      </li>
                    ))}
                  </ul>
                  <div className="hidden sm:block print:block">
                    <table className="w-full text-xs">
                      <thead><tr className="border-b text-muted-foreground">
                        <th scope="col" className="px-2 py-1.5 text-start font-medium">{t("shop")}</th>
                        {columns.map((column) => <th key={column} scope="col" className="px-1.5 py-1.5 text-end font-medium">{t(`col_${column}`)}</th>)}
                      </tr></thead>
                      <tbody>
                        {market.shops.map((shop) => (
                          <tr key={shop.key} className="break-inside-avoid border-b">
                            <th scope="row" className="px-2 py-1 text-start font-normal">
                              <span className="font-semibold">{shop.unit}</span>{" · "}
                              {shop.tenant ?? <span className="text-muted-foreground">{t("vacant")}</span>}
                              {shop.left ? <span className="text-muted-foreground"> ({t("left")})</span> : null}
                              {shop.tenant && shop.noRent ? <span className="block text-muted-foreground">{t("noRent")}</span> : null}
                            </th>
                            {columns.map((column) => (
                              <td key={column} className={cn("whitespace-nowrap px-1.5 py-1 text-end tabular-nums", owed(column, shop[column]))}>
                                {money(shop[column])}
                              </td>
                            ))}
                          </tr>
                        ))}
                        <tr className="border-b bg-muted/30">
                          <th scope="row" className="px-2 py-1.5 text-start font-semibold">{t("total")}</th>
                          {columns.map((column) => <td key={column} className="whitespace-nowrap px-1.5 py-1.5 text-end font-semibold tabular-nums">{money(market.totals[column])}</td>)}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  </>
                ) : null}
                {market.otherIncome > 0 ? (
                  <p className="flex justify-between gap-2 border-b px-3 py-1.5 text-sm"><span>{t("otherIncome")}</span><span className="tabular-nums">{formatTaka(market.otherIncome)}</span></p>
                ) : null}
                {market.expenses.length ? (
                  <>
                    <h4 className="break-after-avoid border-b bg-muted/40 px-3 py-1.5 text-sm font-semibold">{t("marketExpenses")}</h4>
                    <table className="w-full text-xs">
                      <tbody>
                        {market.expenses.map((line, index) => (
                          <tr key={index} className="break-inside-avoid border-b">
                            <td className="whitespace-nowrap px-2 py-1 align-top">{formatDate(line.date, locale)}</td>
                            <th scope="row" className="px-2 py-1 text-start font-normal">
                              {t(`ex_${line.key}`)}
                              {line.detail ? <span className="block text-muted-foreground">{line.detail}</span> : null}
                            </th>
                            <td className="whitespace-nowrap px-2 py-1 text-end align-top tabular-nums">{formatTaka(line.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                ) : null}
                <p className="break-inside-avoid px-3 py-2 text-sm tabular-nums">
                  {t("income")} {formatTaka(market.income)} − {t("expense")} {formatTaka(market.expense)} = <strong>{signed(market.profit)}</strong>
                </p>
              </section>
            ))}

            <section className="break-inside-avoid rounded-lg border">
              <h2 className="border-b bg-muted/60 px-3 py-2 text-base font-semibold">{t("trend")}</h2>
              <ul className="space-y-1.5 px-3 py-3 text-sm">
                {report.trend.map((point) => (
                  <li key={point.month} className="grid grid-cols-[7rem_1fr_7rem] items-center gap-2">
                    <span>{monthLabel(point.month, locale)}</span>
                    <span className="h-3 overflow-hidden rounded-sm bg-muted">
                      <span className={cn("block h-full", point.profit < 0 ? "bg-destructive" : "bg-success")} style={{ width: `${(Math.abs(point.profit) / biggest) * 100}%` }} />
                    </span>
                    <span className={cn("text-end tabular-nums", point.profit < 0 && "text-destructive")}>{signed(point.profit)}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="break-inside-avoid rounded-lg border">
              <h2 className="border-b bg-muted/60 px-3 py-2 text-base font-semibold">{t("dues")}</h2>
              <dl className="grid gap-x-6 gap-y-1 px-3 py-3 text-sm sm:grid-flow-col sm:grid-cols-2 sm:grid-rows-3">
                {[
                  [`${t("rentDue")} (${name})`, report.rent.due], [t("rentSettled"), report.rent.settled], [t("rentLeft"), report.rent.remaining],
                  [t("pastDue"), report.outstanding.rent],
                  [t("utilityDue"), report.outstanding.utility], [t("salaryDue"), report.outstanding.payroll],
                ].map(([label, amount]) => (
                  <div key={label as string} className="flex justify-between gap-2 border-b border-dashed py-1">
                    <dt>{label}</dt><dd className="tabular-nums">{formatTaka(amount as number)}</dd>
                  </div>
                ))}
              </dl>
              <h3 className="border-y bg-muted/40 px-3 py-1.5 text-sm font-semibold">{t("topOwing")}</h3>
              {report.topOwing.length ? (
                <table className="w-full text-sm">
                  <tbody>
                    {report.topOwing.slice(0, TOP_OWING).map((row) => (
                      <tr key={`${row.name}-${row.property}`} className="border-b">
                        <th scope="row" className="px-3 py-1.5 text-start font-normal">
                          {row.name}
                          <span className="block text-xs text-muted-foreground">{row.property} · {t("shop")} {row.units.join(", ")}</span>
                        </th>
                        <td className="whitespace-nowrap px-3 py-1.5 text-end font-semibold text-destructive tabular-nums">{formatTaka(row.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="px-3 py-3 text-sm text-muted-foreground">{t("nobodyOwes")}</p>}
              {report.topOwing.length > TOP_OWING ? <p className="px-3 py-2 text-xs text-muted-foreground">{t("moreOwing", { count: report.topOwing.length - TOP_OWING })}</p> : null}
              {owingFormer > 0 ? <p className="flex justify-between gap-2 px-3 py-2 text-sm"><span>{t("formerOwing")}</span><span className="tabular-nums">{formatTaka(owingFormer)}</span></p> : null}
            </section>

            <section className="break-inside-avoid rounded-lg border">
              <h2 className="border-b bg-muted/60 px-3 py-2 text-base font-semibold">{t("outsideTitle")}</h2>
              {outside.length ? (
                <dl className="px-3 py-2 text-sm">
                  {outside.map((row) => (
                    <div key={row.label} className="flex justify-between gap-2 border-b border-dashed py-1">
                      <dt>{row.label}</dt><dd className="tabular-nums">{formatTaka(row.amount)}</dd>
                    </div>
                  ))}
                </dl>
              ) : <p className="px-3 py-3 text-sm text-muted-foreground">{t("nothingOutside")}</p>}
            </section>
          </>
        ) : null}

        <p className="text-xs text-muted-foreground">{t("basis")}</p>
      </article>
    </div>
  );
}
