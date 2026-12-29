import { getLocale, getTranslations } from "next-intl/server";
import { Printer, ReceiptText, Search } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ReportMonthSelect } from "@/components/properties/report-month-select";
import { AddExpenseDialogGlobal } from "@/components/properties/add-expense-dialog-global";
import { prisma } from "@/lib/prisma";
import { requireCurrentUser } from "@/lib/auth/session";
import { getOwnExpenseCategories, getPropertyUnitOptions } from "@/lib/transactions-data";
import { transactionLabel } from "@/lib/transaction-type-labels";
import { formatDate, formatTaka } from "@/lib/format";
import { dhakaISO } from "@/lib/dhaka-time";
import { voucherNumber } from "@/lib/expense-voucher";

const MAX_SHOWN = 200;

// Every expense bill (voucher) in one place: find one by month, name or number, then open or print it.
export default async function ExpenseVouchersPage({ searchParams }: {
  searchParams: Promise<{ month?: string; q?: string; add?: string }>;
}) {
  await requireCurrentUser();
  const { month: monthParam, q, add } = await searchParams;
  const [t, locale] = await Promise.all([getTranslations("Properties"), getLocale()]);
  const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : undefined;
  const query = q?.trim().slice(0, 60) ?? "";

  // The months that have at least one voucher, newest first.
  const dates = await prisma.expenseVoucher.findMany({ select: { transaction: { select: { date: true } } } });
  const months = [...new Set(dates.map((row) => dhakaISO(row.transaction.date).slice(0, 7)))].sort().reverse();

  const prefix = t("expenseVoucherPrefix");
  // "খ-2026-007", "2026-7" or just "7" find a voucher by its number.
  const numberMatch = query.match(/(?:(\d{4})\s*-\s*)?0*(\d{1,6})$/);
  const monthStart = month ? new Date(`${month}-01T00:00:00.000Z`) : undefined;
  const monthEnd = monthStart ? new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 1)) : undefined;

  const [vouchers, properties, ownCategories] = await Promise.all([
    prisma.expenseVoucher.findMany({
      where: {
        ...(monthStart && monthEnd ? { transaction: { date: { gte: monthStart, lt: monthEnd } } } : {}),
        ...(query ? {
          OR: [
            { payeeName: { contains: query, mode: "insensitive" as const } },
            { payeeContact: { contains: query } },
            { transaction: { notes: { contains: query, mode: "insensitive" as const } } },
            { items: { some: { description: { contains: query, mode: "insensitive" as const } } } },
            ...(numberMatch ? [{ serial: Number(numberMatch[2]), ...(numberMatch[1] ? { year: Number(numberMatch[1]) } : {}) }] : []),
          ],
        } : {}),
      },
      orderBy: [{ year: "desc" }, { serial: "desc" }],
      take: MAX_SHOWN,
      select: {
        id: true, year: true, serial: true, payeeName: true,
        _count: { select: { items: true } },
        transaction: { select: { type: true, expenseCategory: true, date: true, amount: true, notes: true, property: { select: { name: true } } } },
      },
    }),
    getPropertyUnitOptions(),
    getOwnExpenseCategories(),
  ]);
  const total = vouchers.reduce((sum, voucher) => sum + Number(voucher.transaction.amount), 0);
  const listHref = `/transactions/vouchers${month ? `?month=${month}` : ""}`;
  const back = encodeURIComponent(`${listHref}${query ? `${month ? "&" : "?"}q=${encodeURIComponent(query)}` : ""}`);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t("expenseVouchersPageTitle")}</h1>
          <p className="text-sm text-muted-foreground">{t("expenseVouchersPageSubtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ReportMonthSelect month={month ?? "ALL"} months={months} basePath="/transactions/vouchers" allowAll />
          <AddExpenseDialogGlobal
            key={String(add === "expense")}
            properties={properties}
            ownCategories={ownCategories}
            returnTo="/transactions/vouchers"
            label={t("expenseVouchersNew")}
            dismissTo={add === "expense" ? listHref : undefined}
          />
        </div>
      </div>

      <form action="/transactions/vouchers" className="flex max-w-xl items-center gap-2" role="search">
        {month ? <input type="hidden" name="month" value={month} /> : null}
        <label htmlFor="voucher-search" className="sr-only">{t("expenseVouchersSearch")}</label>
        <Input id="voucher-search" name="q" defaultValue={query} placeholder={t("expenseVouchersSearch")} autoComplete="off" />
        <Button type="submit" variant="outline"><Search className="size-4" />{t("expenseVouchersSearchButton")}</Button>
        {query ? <Button variant="ghost" render={<Link href={listHref} />} nativeButton={false}>{t("expenseVouchersClear")}</Button> : null}
      </form>

      {vouchers.length ? (
        <>
          <p className="text-sm text-muted-foreground">
            {t("expenseVouchersCount", { count: vouchers.length })} · {t("expenseVouchersTotal")}: <strong className="text-foreground tabular-nums">{formatTaka(total, 2)}</strong>
            {vouchers.length === MAX_SHOWN ? ` · ${t("expenseVouchersLimited", { count: MAX_SHOWN })}` : null}
          </p>
          <ul className="divide-y rounded-lg border bg-card">
            {vouchers.map((voucher) => {
              const href = `/transactions/vouchers/${voucher.id}?back=${back}`;
              return (
                <li key={voucher.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 sm:p-4">
                  <Link href={href} className="min-w-0 flex-1 basis-64 space-y-0.5 hover:underline-offset-2">
                    <p className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-mono text-sm font-semibold">{voucherNumber(prefix, voucher.year, voucher.serial)}</span>
                      <span className="text-xs text-muted-foreground">{formatDate(voucher.transaction.date, locale)}</span>
                    </p>
                    <p className="truncate font-medium">{voucher.payeeName ?? t("expenseVouchersNoPayee")}</p>
                    <p className="truncate text-sm text-muted-foreground">
                      {transactionLabel(t, voucher.transaction)} · {voucher.transaction.notes ?? "—"} · {voucher.transaction.property?.name ?? t("companyOfficeLabel")}
                      {voucher._count.items > 1 ? ` · ${t("expenseVouchersLines", { count: voucher._count.items })}` : null}
                    </p>
                  </Link>
                  <strong className="text-lg tabular-nums">{formatTaka(Number(voucher.transaction.amount), 2)}</strong>
                  <Button variant="outline" size="sm" render={<Link href={href} />} nativeButton={false}>
                    <Printer className="size-3.5" />{t("expenseVouchersOpen")}
                  </Button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-10 text-center">
          <ReceiptText className="size-8 text-muted-foreground" aria-hidden="true" />
          <p className="font-medium">{query || month ? t("expenseVouchersNoneFound") : t("expenseVouchersEmpty")}</p>
          {query || month ? null : <p className="max-w-md text-sm text-muted-foreground">{t("expenseVouchersEmptyHint")}</p>}
        </div>
      )}
    </div>
  );
}
