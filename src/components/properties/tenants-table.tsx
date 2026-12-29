"use client";

import { dhakaTodayISO } from "@/lib/dhaka-time";
import { useMemo, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Printer } from "lucide-react";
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
import { InitialAvatar } from "@/components/properties/initial-avatar";
import { StatusPill, isRentSettled, rentPillStatus } from "@/components/properties/status-pill";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { TakeMoneyButton } from "@/components/properties/rent-bill-row-actions";
import type { RentTaken } from "@/lib/rent-paid-through";
import { VacateTenantDialog } from "@/components/properties/vacate-tenant-dialog";
import { formatTaka, formatDate } from "@/lib/format";
import { paymentMethodLabel } from "@/lib/payment-method";
import { cn } from "@/lib/utils";
import type { PropertyDetail } from "@/lib/properties-data";

// "current" is everyone still renting; people who moved out are only under "former".
type Filter = "current" | "paid" | "overdue" | "former";
const ALL_PROPERTIES = "ALL";

export function TenantsTable({
  tenants,
  showPropertyColumn = false,
  paidThrough = {},
  rentTakenThisMonth = {},
}: {
  tenants: PropertyDetail["tenants"];
  showPropertyColumn?: boolean;
  // Leases with nothing left to pay, and the month they are paid up to (getRentPaidThrough).
  paidThrough?: Record<string, string>;
  // Rent that came in this month, by lease (getRentTakenThisMonth).
  rentTakenThisMonth?: Record<string, RentTaken[]>;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const [filter, setFilter] = useState<Filter>("current");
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

  // Only meaningful on the cross-property page (showPropertyColumn) — the
  // per-property usage has just one property, so no dropdown is rendered.
  const properties = useMemo(() => {
    const byId = new Map<string, string>();
    tenants.forEach((tn) => {
      if (!byId.has(tn.propertyId)) byId.set(tn.propertyId, tn.propertyName);
    });
    return Array.from(byId, ([id, name]) => ({ id, name }));
  }, [tenants]);

  // A tenancy "existed" within [dateFrom, dateTo] if its lease span overlaps
  // that range at all — an ongoing lease (leftOn === null) has no upper
  // bound, so it always overlaps any range that isn't entirely before its
  // start. Either side of the range can be left open (only one date picked).
  // Search, property and dates apply first, so the tab counts match what is found.
  const matching = useMemo(() => {
    const search = query.trim().normalize("NFC").toLowerCase();
    const rangeStart = dateFrom ? new Date(dateFrom) : null;
    const rangeEnd = dateTo ? new Date(dateTo) : null;
    if (rangeEnd) rangeEnd.setDate(rangeEnd.getDate() + 1); // inclusive of the "to" day

    return tenants.filter((tn) => {
      if (propertyFilter !== ALL_PROPERTIES && tn.propertyId !== propertyFilter) return false;
      if (search && !`${tn.tenantName} ${tn.contactInfo ?? ""} ${tn.propertyName} ${tn.unitLabel}`.normalize("NFC").toLowerCase().includes(search)) return false;
      const leaseEnd = tn.leftOn ? new Date(tn.leftOn) : null;
      const startsBeforeRangeEnds = !rangeEnd || new Date(tn.startDate) < rangeEnd;
      const endsAfterRangeStarts = !rangeStart || !leaseEnd || leaseEnd >= rangeStart;
      return startsBeforeRangeEnds && endsAfterRangeStarts;
    });
  }, [tenants, propertyFilter, query, dateFrom, dateTo]);

  const current = matching.filter((tn) => tn.leaseStatus === "ACTIVE");
  const former = matching.filter((tn) => tn.leaseStatus !== "ACTIVE");
  const filtered =
    filter === "paid"
      ? current.filter((tn) => isRentSettled(tn.rentStatus, tn.overdueAmount))
      : filter === "overdue"
        ? current.filter((tn) => tn.pastDueAmount > 0)
        : filter === "former"
          ? former
          : current;
  const { visible, pager } = usePage(filtered, [filter, propertyFilter, query, dateFrom, dateTo].join("|"), LONG_PAGE);

  if (tenants.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">{t("noTenants")}</p>;
  }

  const filters: { key: Filter; label: string }[] = [
    { key: "current", label: t("tabCurrent", { count: current.length }) },
    { key: "paid", label: t("filterPaid") },
    { key: "overdue", label: t("filterOverdue") },
    { key: "former", label: t("tabLeft", { count: former.length }) },
  ];

  return (
    <div data-paged className="flex scroll-mt-20 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {filters.filter(({ key }) => !showPropertyColumn || key === "current" || key === "former").map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition-colors max-md:px-3.5 max-md:py-2",
                filter === f.key
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-input text-muted-foreground hover:bg-muted"
              )}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {showPropertyColumn ? (
            <Input value={query} onChange={(event) => setQuery(event.target.value)}
              aria-label={t("rentSearchPlaceholder")} placeholder={t("rentSearchPlaceholder")} className="h-8 w-44" />
          ) : null}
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

          {showPropertyColumn && properties.length > 0 ? (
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
      </div>

      {filtered.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("noTenants")}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("tenant")}</TableHead>
              {showPropertyColumn ? <TableHead>{t("propertyLabel")}</TableHead> : null}
              <TableHead>{t("unit")}</TableHead>
              <TableHead className="text-right">{t("rentAmountColumn")}</TableHead>
              {!showPropertyColumn ? <TableHead>{t("paymentMethod")}</TableHead> : null}
              {!showPropertyColumn ? <TableHead>{t("utilityBillStatusColumn")}</TableHead> : null}
              <TableHead>{t(showPropertyColumn ? "overdueRent" : "thisMonth")}</TableHead>
              <TableHead className="text-right">{t("downpaymentBalance")}</TableHead>
              <TableHead className="text-right">{t("actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((tn) => {
              const isFormer = tn.leaseStatus !== "ACTIVE";
              return (
                <TableRow key={tn.id}>
                  <TableCell>
                    <Link href={`/tenants/${tn.id}`} className="flex items-center gap-2 hover:underline">
                      <InitialAvatar name={tn.tenantName} />
                      <div className="flex flex-col">
                        {tn.tenantName}
                        {tn.contactInfo ? (
                          <span className="font-mono text-xs text-muted-foreground">{tn.contactInfo}</span>
                        ) : null}
                      </div>
                    </Link>
                  </TableCell>
                  {showPropertyColumn ? (
                    <TableCell>
                      <Link
                        href={`/properties/${tn.propertyId}`}
                        className="text-muted-foreground hover:text-foreground hover:underline"
                      >
                        {tn.propertyName}
                      </Link>
                    </TableCell>
                  ) : null}
                  <TableCell className="font-mono text-muted-foreground">{tn.unitLabel}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">
                    {formatTaka(tn.monthlyRentAmount + tn.serviceChargeAmount)}
                  </TableCell>
                  {!showPropertyColumn ? <TableCell>
                    {isFormer ? (
                      <span className="text-muted-foreground">—</span>
                    ) : tn.rentStatus === "ADJUSTED_FROM_DOWNPAYMENT" ? (
                      <span className="text-xs font-medium text-primary">
                        {t("adjustedFromDownpayment")}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">{paymentMethodLabel(t, tn.paymentMethod)}</span>
                    )}
                  </TableCell> : null}
                  {!showPropertyColumn ? <TableCell>
                    {tn.utilityBillStatus ? (
                      <Badge
                        className={cn(
                          "border-transparent",
                          tn.utilityBillStatus === "PAID"
                            ? "bg-success/15 text-success"
                            : "bg-warning/15 text-warning"
                        )}
                      >
                        {tn.utilityBillStatus === "PAID" ? t("paid") : t("billStatusUnpaid")}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell> : null}
                  <TableCell>
                    {isFormer ? (
                      <div className="flex flex-col gap-0.5">
                        <Badge className={cn("w-fit border-transparent", tn.formerDueAmount > 0 ? "bg-destructive/10 text-destructive" : "bg-success/15 text-success")}>
                          {tn.formerDueAmount > 0 ? t("leftDue", { amount: formatTaka(tn.formerDueAmount) }) : t("leftNoDue")}
                        </Badge>
                        {tn.leftOn ? (
                          <span className="text-xs text-muted-foreground">
                            {t("vacatedOn")}: {formatDate(tn.leftOn, locale)}
                          </span>
                        ) : null}
                      </div>
                    ) : showPropertyColumn ? (
                      tn.pastDueAmount > 0 ? (
                        <div className="flex flex-col gap-0.5">
                          <span className="font-mono font-semibold text-destructive tabular-nums">{formatTaka(tn.pastDueAmount)}</span>
                          {tn.pastDueMonthsCount > 1 ? (
                            <span className="text-xs text-muted-foreground">{t("monthsOverdueCount", { count: tn.pastDueMonthsCount })}</span>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">{t("leftNoDue")}</span>
                      )
                    ) : (
                      <div className="flex flex-col gap-0.5">
                        <StatusPill status={rentPillStatus(tn.rentStatus, tn.rentPastDue)} labels={rentStatusLabels} />
                        {tn.pastDueMonthsCount > 1 ? (
                          <span className="text-xs font-medium text-destructive">
                            {t("monthsOverdueCount", { count: tn.pastDueMonthsCount })}
                          </span>
                        ) : null}
                      </div>
                    )}
                  </TableCell>
                  <TableCell
                    className={cn(
                      "text-right font-mono tabular-nums",
                      isFormer ? "text-muted-foreground" : undefined
                    )}
                  >
                    {formatTaka(tn.currentDownpaymentBalance)}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {!showPropertyColumn ? <Button
                        variant="outline"
                        size="icon-sm"
                        title={t("invoiceLabel")}
                        render={<Link href={`/tenants/${tn.id}/invoice`} />}
                        nativeButton={false}
                        className="border-primary/40 text-primary hover:bg-primary/10"
                      >
                        <Printer className="size-3.5" />
                        <span className="sr-only">{t("invoiceLabel")}</span>
                      </Button> : null}
                      {isFormer ? null : (
                        <>
                          {!showPropertyColumn ? <TakeMoneyButton leaseId={tn.id} month={dhakaTodayISO().slice(0, 7)} iconOnly paidThrough={paidThrough[tn.id]} rentTakenThisMonth={rentTakenThisMonth[tn.id]}
                            label={`${t("collectRent")} · ${tn.tenantName}`} /> : null}
                          <VacateTenantDialog
                            leaseId={tn.id}
                            propertyId={tn.propertyId}
                            tenantName={tn.tenantName}
                            unitLabel={tn.unitLabel}
                            currentDownpaymentBalance={tn.currentDownpaymentBalance}
                            dues={tn.overdueMonths}
                            startDate={tn.startDate}
                            returnTo={showPropertyColumn ? "/tenants" : undefined}
                            iconOnly
                          />
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Pager {...pager} />
    </div>
  );
}
