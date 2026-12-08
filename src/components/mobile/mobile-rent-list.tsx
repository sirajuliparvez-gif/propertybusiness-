"use client";

import { isMonthPastDue, RENT_DUE_DAY } from "@/lib/rent-ledger";
import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Printer, Search } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { InitialAvatar } from "@/components/properties/initial-avatar";
import { StatusPill, isRentSettled, rentPillStatus } from "@/components/properties/status-pill";
import { RentBillDates, RentBillRowActions } from "@/components/properties/rent-bill-row-actions";
import { groupRentRows } from "@/lib/combined-rent";
import { Button } from "@/components/ui/button";
import { formatTaka, monthLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { RentCollectionData } from "@/lib/tenants-data";
import { RentMonthSelect } from "@/components/properties/rent-month-select";
import { RentReceivedLines } from "@/components/properties/rent-received-lines";
import { RentCashNote } from "@/components/properties/rent-cash-note";
import { DepartedReceipts } from "@/components/properties/departed-receipts";

type Filter = "pending" | "all" | "paid" | "overdue" | "ready";

export function MobileRentList({
  payments,
  totalDue,
  totalCollected,
  totalRemaining,
  cash,
  billCash,
  departedReceipts,
  collectionRate,
  selectedMonth,
  availableMonths,
  tenantLeaseId,
  readyBills = 0,
}: RentCollectionData & { tenantLeaseId?: string; readyBills?: number }) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const [filter, setFilter] = useState<Filter>(tenantLeaseId ? "all" : "pending");
  const [query, setQuery] = useState("");

  const rentStatusLabels = {
    PAID: t("paid"),
    PARTIAL: t("pending"),
    UNPAID: t("overdueStatus"),
    PENDING: t("dueInPeriod"),
    ADJUSTED_FROM_DOWNPAYMENT: t("paid"),
  };

  const rows = useMemo(() => groupRentRows(payments), [payments]);
  const [openRows, setOpenRows] = useState<string[]>([]);

  const counts = useMemo(
    () => ({
      all: rows.length,
      pending: rows.filter((p) => !isRentSettled(p.rentStatus, p.overdueAmount)).length,
      paid: rows.filter((p) => isRentSettled(p.rentStatus, p.overdueAmount) || p.received.length > 0).length
        + new Set(departedReceipts.map((receipt) => receipt.leaseId)).size,
      overdue: rows.filter((p) => p.pastDueAmount > 0).length,
      ready: rows.filter((p) => p.readyAt).length,
    }),
    [rows, departedReceipts]
  );

  const searching = query.trim() !== "";
  const filtered = useMemo(() => {
    const byStatus =
      filter === "pending"
        ? rows.filter((p) => !isRentSettled(p.rentStatus, p.overdueAmount))
        : filter === "paid"
        ? rows.filter((p) => isRentSettled(p.rentStatus, p.overdueAmount) || p.received.length > 0)
        : filter === "ready"
          ? rows.filter((p) => p.readyAt)
          : filter === "overdue"
          ? rows.filter((p) => p.pastDueAmount > 0)
          : rows;
    const q = query.trim().normalize("NFC").toLowerCase();
    if (!q) return byStatus;
    // A tenant who has already paid must still be findable while the "unpaid" tab is on.
    return rows.filter((p) =>
      `${p.tenantName} ${p.contactInfo ?? ""} ${p.propertyName} ${p.unitLabel}`.normalize("NFC").toLowerCase().includes(q)
    );
  }, [rows, filter, query]);

  const filters: { key: Filter; label: string }[] = [
    { key: "pending", label: t("filterCollectionPending") },
    { key: "all", label: t("filterAll") },
    // Anyone who gave money this month, for any month's rent: so it can overlap "to collect".
    { key: "paid", label: t("filterMoneyIn") },
    { key: "overdue", label: t("filterPastDue") },
    { key: "ready", label: t("filterBillReady") },
  ];

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4 md:hidden">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("rentCollectionTitle")}</h1>
          <p className="text-sm text-muted-foreground">{t("rentPageSubtitle")}</p>
        </div>
        <RentMonthSelect months={availableMonths} selectedMonth={selectedMonth} tenantLeaseId={tenantLeaseId} />
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">{t("collectionRate")}</p>
            <span className="font-mono text-sm font-bold tabular-nums">{collectionRate}%</span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-success" style={{ width: `${collectionRate}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {t("rentDuesCollected", { month: monthLabel(selectedMonth, locale), amount: formatTaka(totalCollected) })}
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div>
              <p className="font-mono text-sm font-bold tabular-nums">{formatTaka(totalDue)}</p>
              <p className="text-[10px] leading-tight text-muted-foreground">{t("expectedIncome")}</p>
            </div>
            <div>
              <p className="font-mono text-sm font-bold tabular-nums text-success">
                {formatTaka(cash.total)}
              </p>
              <p className="text-[10px] leading-tight text-muted-foreground">{t("collectedForMonth")}</p>
            </div>
            <div>
              <p className={cn("font-mono text-sm font-bold tabular-nums", totalRemaining <= 0 ? "text-muted-foreground" : isMonthPastDue(selectedMonth, RENT_DUE_DAY) ? "text-destructive" : "text-warning")}>
                {formatTaka(totalRemaining)}
              </p>
              <p className="text-[10px] leading-tight text-muted-foreground">{t("collectionPendingAmount")}</p>
            </div>
          </div>
          <RentCashNote cash={cash} bills={billCash} month={selectedMonth} className="mt-2 text-center" />
        </CardContent>
      </Card>

      <InputGroup>
        <InputGroupAddon>
          <Search className="size-4 opacity-50" />
        </InputGroupAddon>
        <InputGroupInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("rentSearchPlaceholder")}
          aria-label={t("rentSearchLabel")}
        />
      </InputGroup>

      <div className="flex flex-wrap gap-1.5">
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            aria-pressed={filter === f.key}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium transition-colors max-md:px-3.5 max-md:py-2",
              filter === f.key
                ? "border-primary bg-primary/10 text-primary"
                : "border-input text-muted-foreground hover:bg-muted"
            )}
          >
            {f.label} <span className="opacity-60">({counts[f.key]})</span>
          </button>
        ))}
      </div>

      {filter === "ready" && readyBills > 0 && !tenantLeaseId ? (
        <Button variant="outline" className="border-success/50 text-success" nativeButton={false}
          render={<Link href="/rent/ready-bills" />}>
          <Printer className="size-4" />{t("rentPrintReadyBills", { count: readyBills })}
        </Button>
      ) : null}
      {searching ? <p className="text-xs text-muted-foreground">{t("rentSearchAllTabs")}</p> : null}

      {filtered.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("noRentSearchResults")}</p>
      ) : (
        <Card className="overflow-hidden p-0">
          <ul className="divide-y">
            {filtered.flatMap((row) =>
              row.shops && openRows.includes(row.id) ? [row, ...row.shops.map((shop) => ({ ...shop, shops: null }))] : [row]
            ).map((p) => (
              <li key={p.shops ? `group-${p.id}` : p.id} className={cn("space-y-2 px-4 py-3", p.pastDueAmount > 0 ? "bg-destructive/5" : undefined)}>
                <div className="flex min-w-0 items-center gap-3">
                  <InitialAvatar name={p.tenantName} />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm font-medium">{p.tenantName}</p>
                    {/* Shop number first: a long market name used to cut off "-৩" and the shop. */}
                    <p className="line-clamp-2 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{t("rentCardShop", { unit: p.unitLabel })}</span> · {p.propertyName}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-sm font-semibold tabular-nums">
                      {p.overdueAmount > 0
                        ? `${t("remaining")} ${formatTaka(p.overdueAmount, 2)}`
                        : formatTaka(p.selectedDueAmount, 2)}
                    </p>
                    <StatusPill status={rentPillStatus(p.rentStatus, p.rentPastDue)} labels={rentStatusLabels} />
                    {p.olderDueAmount > 0 ? (
                      <p className="mt-1 text-xs font-semibold text-destructive">{t("olderDueNote", { amount: formatTaka(p.olderDueAmount, 2) })}</p>
                    ) : null}
                  </div>
                </div>
                <RentReceivedLines receipts={p.received} />
                {p.lastPrintedAt || p.lastReceivedAt || p.readyAt ? (
                  <RentBillDates readyAt={p.readyAt} readyMonth={selectedMonth} lastPrintedAt={p.lastPrintedAt} lastReceivedAt={p.lastReceivedAt} />
                ) : null}
                {p.shops ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button type="button" size="sm" variant="ghost" className="px-0 text-primary" aria-expanded={openRows.includes(p.id)}
                      onClick={() => setOpenRows((ids) => ids.includes(p.id) ? ids.filter((id) => id !== p.id) : [...ids, p.id])}>
                      {t(openRows.includes(p.id) ? "togetherHideShops" : "togetherShowShops", { count: p.shops.length })}
                    </Button>
                    <RentBillRowActions leaseId={p.id} month={selectedMonth} paidThrough={p.paidThrough} rentTakenThisMonth={p.received} revision={p.printRevision} ready={!!p.readyAt} due={p.overdueAmount > 0} scoped={false} together className="ms-auto" />
                  </div>
                ) : (
                  <RentBillRowActions leaseId={p.id} month={selectedMonth} paidThrough={p.paidThrough} rentTakenThisMonth={p.received} revision={p.printRevision} ready={!!p.readyAt} due={p.overdueAmount > 0} scoped={!!tenantLeaseId} />
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {filter === "paid" && !searching ? <DepartedReceipts receipts={departedReceipts} /> : null}
    </div>
  );
}
