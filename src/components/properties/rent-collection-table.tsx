"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Printer, Search } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LONG_PAGE, Pager, usePage } from "@/components/pager";
import { Link } from "@/i18n/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { InitialAvatar } from "@/components/properties/initial-avatar";
import { StatusPill, isRentSettled, rentPillStatus } from "@/components/properties/status-pill";
import { RentBillDates, RentBillRowActions } from "@/components/properties/rent-bill-row-actions";
import { RentReceivedLines } from "@/components/properties/rent-received-lines";
import { DepartedReceipts } from "@/components/properties/departed-receipts";
import { groupRentRows } from "@/lib/combined-rent";
import { formatTaka } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { RentCollectionData } from "@/lib/tenants-data";

type Filter = "pending" | "all" | "paid" | "overdue" | "ready";
const ALL_PROPERTIES = "ALL";

export function RentCollectionTable({
  payments,
  departedReceipts,
  selectedMonth,
  tenantLeaseId,
  readyBills = 0,
}: {
  // Bills waiting to be printed, in every month.
  readyBills?: number;
  payments: RentCollectionData["payments"];
  departedReceipts: RentCollectionData["departedReceipts"];
  selectedMonth: string;
  tenantLeaseId?: string;
}) {
  const t = useTranslations("Properties");
  const arrears = useTranslations("RentArrears");
  const [filter, setFilter] = useState<Filter>(tenantLeaseId ? "all" : "pending");
  const [propertyFilter, setPropertyFilter] = useState(ALL_PROPERTIES);
  const [query, setQuery] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const rentStatusLabels = {
    PAID: t("paid"),
    PARTIAL: t("pending"),
    UNPAID: t("overdueStatus"),
    PENDING: t("dueInPeriod"),
    ADJUSTED_FROM_DOWNPAYMENT: t("paid"),
  };

  const properties = useMemo(() => {
    const byId = new Map<string, string>();
    payments.forEach((p) => {
      if (!byId.has(p.propertyId)) byId.set(p.propertyId, p.propertyName);
    });
    return Array.from(byId, ([id, name]) => ({ id, name }));
  }, [payments]);

  // One row per tenant and market; a page already narrowed to one lease keeps its single row.
  const rows = useMemo(() => groupRentRows(payments), [payments]);
  const [openRows, setOpenRows] = useState<string[]>([]);

  const counts = useMemo(
    () => ({
      all: rows.length,
      pending: rows.filter((p) => !isRentSettled(p.rentStatus, p.overdueAmount)).length,
      // Settled for this month, or gave money in it (for any month's rent).
      paid: rows.filter((p) => isRentSettled(p.rentStatus, p.overdueAmount) || p.received.length > 0).length
        + new Set(departedReceipts.map((receipt) => receipt.leaseId)).size,
      overdue: rows.filter((p) => p.pastDueAmount > 0).length,
      ready: rows.filter((p) => p.readyAt).length,
    }),
    [rows, departedReceipts]
  );

  const filtered = useMemo(() => {
    const byProperty =
      propertyFilter === ALL_PROPERTIES ? rows : rows.filter((p) => p.propertyId === propertyFilter);
    const byStatus =
      filter === "pending"
        ? byProperty.filter((p) => !isRentSettled(p.rentStatus, p.overdueAmount))
        : filter === "paid"
        ? byProperty.filter((p) => isRentSettled(p.rentStatus, p.overdueAmount) || p.received.length > 0)
        : filter === "ready"
          ? byProperty.filter((p) => p.readyAt)
          : filter === "overdue"
          ? byProperty.filter((p) => p.pastDueAmount > 0)
          : byProperty;

    const q = query.trim().normalize("NFC").toLowerCase();
    // Search looks through every tab (the chosen property still applies).
    const byQuery = !q
      ? byStatus
      : byProperty.filter((p) =>
          `${p.tenantName} ${p.contactInfo ?? ""} ${p.propertyName} ${p.unitLabel}`.normalize("NFC").toLowerCase().includes(q)
        );

    if (!dateFrom && !dateTo) return byQuery;
    const rangeStart = dateFrom ? new Date(dateFrom) : null;
    const rangeEnd = dateTo ? new Date(dateTo) : null;
    if (rangeEnd) rangeEnd.setDate(rangeEnd.getDate() + 1); // inclusive of the "to" day

    return byQuery.filter((p) => {
      if (!p.currentDueDate) return false;
      const due = new Date(p.currentDueDate);
      return (!rangeStart || due >= rangeStart) && (!rangeEnd || due < rangeEnd);
    });
  }, [rows, filter, propertyFilter, query, dateFrom, dateTo]);
  const { visible, pager } = usePage(filtered, [filter, propertyFilter, query, dateFrom, dateTo].join("|"), LONG_PAGE);

  if (payments.length === 0 && departedReceipts.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">{t("noTenants")}</p>;
  }

  const filters: { key: Filter; label: string }[] = [
    { key: "pending", label: t("filterCollectionPending") },
    { key: "all", label: t("filterAll") },
    // Anyone who gave money this month, for any month's rent: so it can overlap "to collect".
    { key: "paid", label: t("filterMoneyIn") },
    { key: "overdue", label: t("filterPastDue") },
    { key: "ready", label: t("filterBillReady") },
  ];

  return (
    <div data-paged className="flex scroll-mt-20 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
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

        <div className="flex flex-wrap items-center gap-2">
          {readyBills > 0 && !tenantLeaseId ? (
            <Button size="sm" variant="outline" className="h-8 border-success/50 text-success"
              render={<Link href="/rent/ready-bills" />} nativeButton={false}>
              <Printer className="size-3.5" />{t("rentPrintReadyBills", { count: readyBills })}
            </Button>
          ) : null}
          <InputGroup className="h-8 w-64">
            <InputGroupAddon>
              <Search className="size-3.5 opacity-50" />
            </InputGroupAddon>
            <InputGroupInput
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("rentSearchPlaceholder")}
              aria-label={t("rentSearchLabel")}
              className="text-xs"
            />
          </InputGroup>
        </div>
      </div>
      {query.trim() ? <p className="text-xs text-muted-foreground">{t("rentSearchAllTabs")}</p> : null}

      <details className="text-sm">
        <summary className="w-fit cursor-pointer text-muted-foreground">
          {arrears("moreFilters")}
          {dateFrom || dateTo || propertyFilter !== ALL_PROPERTIES ? ` · ${t("rentFiltersApplied")}` : null}
        </summary>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label={t("dateRangeFrom")}
            className="h-8 w-36 text-xs"
          />
          <span className="text-xs text-muted-foreground">–</span>
          <Input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label={t("dateRangeTo")}
            className="h-8 w-36 text-xs"
          />
          {dateFrom || dateTo ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-xs"
              onClick={() => {
                setDateFrom("");
                setDateTo("");
              }}
            >
              {t("clearDateRange")}
            </Button>
          ) : null}

          {properties.length > 0 ? (
            <Select
              value={propertyFilter}
              onValueChange={(v) => setPropertyFilter(v ?? ALL_PROPERTIES)}
              items={[
                { value: ALL_PROPERTIES, label: t("allProperties") },
                ...properties.map((p) => ({ value: p.id, label: p.name })),
              ]}
            >
              <SelectTrigger className="h-8 w-48 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_PROPERTIES}>{t("allProperties")}</SelectItem>
                {properties.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
      </details>

      {filtered.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("noRentSearchResults")}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("tenant")}</TableHead>
              <TableHead className="hidden 2xl:table-cell">{t("propertyLabel")}</TableHead>
              <TableHead className="hidden 2xl:table-cell">{t("unit")}</TableHead>
              <TableHead className="text-right whitespace-normal 2xl:whitespace-nowrap">{t("rentAmountColumn")}</TableHead>
              <TableHead className="text-right">{t("invoiceSimplePaid")}</TableHead>
              <TableHead className="text-right">{t("remaining")}</TableHead>
              <TableHead>{t("status")}</TableHead>
              <TableHead className="hidden 2xl:table-cell">{t("rentBillDates")}</TableHead>
              <TableHead className="sticky right-0 bg-background text-right">{t("actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.flatMap((row) =>
              row.shops && openRows.includes(row.id) ? [row, ...row.shops.map((shop) => ({ ...shop, shops: null }))] : [row]
            ).map((p) => {
              return (
                <TableRow key={p.shops ? `group-${p.id}` : p.id} className={p.pastDueAmount > 0 ? "bg-destructive/5" : undefined}>
                  <TableCell>
                    <Link href={`/tenants/${p.id}`} className="flex items-center gap-2 hover:underline">
                      <InitialAvatar name={p.tenantName} />
                      <div className="flex flex-col">
                        {p.tenantName}
                        <span className="text-xs text-muted-foreground 2xl:hidden">{p.propertyName} · {p.unitLabel}</span>
                        {p.contactInfo ? (
                          <span className="font-mono text-xs text-muted-foreground">{p.contactInfo}</span>
                        ) : null}
                        {p.lastPrintedAt || p.lastReceivedAt || p.readyAt ? (
                          <div className="mt-1 2xl:hidden">
                            <RentBillDates readyAt={p.readyAt} readyMonth={selectedMonth} lastPrintedAt={p.lastPrintedAt} lastReceivedAt={p.lastReceivedAt} />
                          </div>
                        ) : null}
                      </div>
                    </Link>
                    <div className="mt-1"><RentReceivedLines receipts={p.received} /></div>
                    {p.shops ? (
                      <button type="button" aria-expanded={openRows.includes(p.id)} className="mt-1 text-xs font-medium text-primary hover:underline"
                        onClick={() => setOpenRows((ids) => ids.includes(p.id) ? ids.filter((id) => id !== p.id) : [...ids, p.id])}>
                        {t(openRows.includes(p.id) ? "togetherHideShops" : "togetherShowShops", { count: p.shops.length })}
                      </button>
                    ) : null}
                  </TableCell>
                  <TableCell className="hidden 2xl:table-cell">
                    <Link
                      href={`/properties/${p.propertyId}`}
                      className="text-muted-foreground hover:text-foreground hover:underline"
                    >
                      {p.propertyName}
                    </Link>
                  </TableCell>
                  <TableCell className="hidden max-w-40 whitespace-normal font-mono text-muted-foreground 2xl:table-cell">{p.unitLabel}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">
                    {formatTaka(p.selectedDueAmount, 2)}
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums">
                    {formatTaka(p.selectedPaidAmount, 2)}
                  </TableCell>
                  <TableCell className={cn("text-right font-mono tabular-nums", p.overdueAmount > 0 && "font-semibold", p.pastDueAmount > 0 ? "text-destructive" : p.overdueAmount > 0 && "text-warning")}>
                    {formatTaka(p.overdueAmount, 2)}
                    {p.olderDueAmount > 0 ? (
                      <span className="block text-xs font-semibold text-destructive">{t("olderDueNote", { amount: formatTaka(p.olderDueAmount, 2) })}</span>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-0.5">
                      <StatusPill status={rentPillStatus(p.rentStatus, p.rentPastDue)} labels={rentStatusLabels} />
                      {p.pastDueMonthsCount > 1 ? (
                        <span className="text-xs font-medium text-destructive">
                          {t("monthsOverdueCount", { count: p.pastDueMonthsCount })}
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="hidden 2xl:table-cell">
                    <RentBillDates readyAt={p.readyAt} readyMonth={selectedMonth} lastPrintedAt={p.lastPrintedAt} lastReceivedAt={p.lastReceivedAt} />
                  </TableCell>
                  <TableCell className="sticky right-0 bg-background text-right">
                    {p.shops ? (
                      <RentBillRowActions leaseId={p.id} month={selectedMonth} paidThrough={p.paidThrough} rentTakenThisMonth={p.received} revision={p.printRevision} ready={!!p.readyAt} due={p.overdueAmount > 0} scoped={false} together className="flex-col items-end 2xl:flex-row 2xl:items-center" />
                    ) : (
                      <RentBillRowActions leaseId={p.id} month={selectedMonth} paidThrough={p.paidThrough} rentTakenThisMonth={p.received} revision={p.printRevision} ready={!!p.readyAt} due={p.overdueAmount > 0} scoped={!!tenantLeaseId} className="flex-col items-end 2xl:flex-row 2xl:items-center" />
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Pager {...pager} />
      {filter === "paid" && !query.trim() && propertyFilter === ALL_PROPERTIES ? <DepartedReceipts receipts={departedReceipts} /> : null}
    </div>
  );
}
