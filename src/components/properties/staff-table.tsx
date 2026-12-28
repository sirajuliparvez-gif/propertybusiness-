"use client";

import { useMemo, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Printer } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Link } from "@/i18n/navigation";
import { InitialAvatar } from "@/components/properties/initial-avatar";
import { dhakaISO } from "@/lib/dhaka-time";
import { SalaryAdvanceBadge } from "@/components/properties/salary-advance-badge";
import { StatusPill, isRentSettled, payrollPillStatus } from "@/components/properties/status-pill";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmployeeActions } from "@/components/properties/employee-actions";
import { RecordPayrollPaymentDialog } from "@/components/properties/record-payroll-payment-dialog";
import { formatTaka, formatDate } from "@/lib/format";
import { paymentMethodLabel } from "@/lib/payment-method";
import { cn } from "@/lib/utils";
import { MoreFilters } from "@/components/properties/more-filters";
import { RowMenu } from "@/components/properties/row-menu";
import type { PropertyDetail } from "@/lib/properties-data";
import type { AllStaffData } from "@/lib/employees-data";

type Filter = "all" | "paid" | "overdue" | "inactive" | "former";
const ALL_PROPERTIES = "ALL";
const COMPANY_STAFF = "COMPANY";

export function StaffTable({
  staff,
  payrollCost,
  propertyId,
  selectedMonth,
  showPropertyColumn = false,
}: {
  staff: PropertyDetail["staff"] | AllStaffData["staff"];
  payrollCost: number;
  propertyId?: string;
  selectedMonth?: string;
  showPropertyColumn?: boolean;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const [filter, setFilter] = useState<Filter>("all");
  const [propertyFilter, setPropertyFilter] = useState(ALL_PROPERTIES);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const payrollStatusLabels = { PAID: t("paid"), PARTIAL: t("pending"), PENDING: t("dueInPeriod"), UNPAID: t("overdueStatus") };

  // Only meaningful on the cross-property page (showPropertyColumn) — the
  // per-property usage has just one property, so no dropdown is rendered.
  const properties = useMemo(() => {
    if (!showPropertyColumn) return [];
    const byId = new Map<string, string>();
    (staff as AllStaffData["staff"]).forEach((s) => {
      if (s.propertyId && !byId.has(s.propertyId)) byId.set(s.propertyId, s.propertyName!);
    });
    return Array.from(byId, ([id, name]) => ({ id, name }));
  }, [staff, showPropertyColumn]);

  const hasCompanyStaff = useMemo(
    () => showPropertyColumn && (staff as AllStaffData["staff"]).some((s) => !s.propertyId),
    [staff, showPropertyColumn]
  );

  // A staff member "existed" within [dateFrom, dateTo] if their employment
  // span overlaps that range — joinedAt is always set, terminatedAt is only
  // set once actually let go (still-employed staff, active or inactive,
  // has no upper bound so they always overlap unless the range is entirely
  // before they joined). Mirrors TenantsTable's lease-span overlap filter.
  const filtered = useMemo(() => {
    const byProperty =
      !showPropertyColumn || propertyFilter === ALL_PROPERTIES
        ? staff
        : propertyFilter === COMPANY_STAFF
          ? (staff as AllStaffData["staff"]).filter((s) => !s.propertyId)
          : (staff as AllStaffData["staff"]).filter((s) => s.propertyId === propertyFilter);

    const byStatus =
      filter === "paid"
        ? byProperty.filter((s) => (selectedMonth || s.status === "ACTIVE") && isRentSettled(s.payrollStatus, s.overdueAmount))
        : filter === "overdue"
          ? byProperty.filter((s) => s.pastDueAmount > 0)
          : filter === "inactive"
            ? byProperty.filter((s) => s.status === "INACTIVE")
            : filter === "former"
              ? byProperty.filter((s) => s.status === "TERMINATED")
              : byProperty;

    if (!dateFrom && !dateTo) return byStatus;

    const rangeStart = dateFrom ? new Date(dateFrom) : null;
    const rangeEnd = dateTo ? new Date(dateTo) : null;
    if (rangeEnd) rangeEnd.setDate(rangeEnd.getDate() + 1); // inclusive of the "to" day

    return byStatus.filter((s) => {
      const joinedAt = new Date(s.joinedAt);
      const terminatedAt = s.terminatedAt ? new Date(s.terminatedAt) : null;
      const startsBeforeRangeEnds = !rangeEnd || joinedAt < rangeEnd;
      const endsAfterRangeStarts = !rangeStart || !terminatedAt || terminatedAt >= rangeStart;
      return startsBeforeRangeEnds && endsAfterRangeStarts;
    });
  }, [staff, filter, propertyFilter, showPropertyColumn, dateFrom, dateTo, selectedMonth]);

  if (staff.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">{t("noStaff")}</p>;
  }

  const filters: { key: Filter; label: string }[] = [
    { key: "all", label: t("filterAll") },
    { key: "paid", label: t("filterPaid") },
    { key: "overdue", label: t("filterOverdue") },
    { key: "inactive", label: t("filterInactive") },
    { key: "former", label: t("filterFormer") },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {filters.map((f) => (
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
          <MoreFilters from={dateFrom} to={dateTo} onDates={(from, to) => { setDateFrom(from); setDateTo(to); }}
            place={propertyFilter} onPlace={setPropertyFilter} allPlace={ALL_PROPERTIES} places={hasCompanyStaff ? [{ id: COMPANY_STAFF, name: t("companyStaffLabel") }, ...properties] : properties} />
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("noStaff")}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("employee")}</TableHead>
              {showPropertyColumn ? <TableHead>{t("propertyLabel")}</TableHead> : null}
              <TableHead className="hidden 2xl:table-cell">{t("joined")}</TableHead>
              <TableHead className="text-right">{t("salary")}</TableHead>
              <TableHead className="hidden xl:table-cell">{t("paymentMethod")}</TableHead>
              <TableHead>{t("thisMonth")}</TableHead>
              <TableHead className="sticky right-0 bg-background text-right">{t("actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((s) => {
              const isInactive = s.status === "INACTIVE";
              const isTerminated = s.status === "TERMINATED";
              const rowPropertyId = propertyId ?? (s as { propertyId?: string | null }).propertyId ?? null;
              const rowPropertyName = (s as { propertyName?: string | null }).propertyName;
              return (
                <TableRow key={s.id} className={isInactive || (isTerminated && s.overdueAmount <= 0 && s.advanceTaken <= 0) ? "opacity-60" : undefined}>
                  <TableCell>
                    <Link href={`/employees/${s.id}`} className="flex items-center gap-2 hover:underline">
                      <InitialAvatar name={s.name} />
                      <span className="flex min-w-0 flex-col">
                        {s.name}
                        <span className="text-xs text-muted-foreground">
                          {s.role}{s.contactInfo ? <span className="font-mono"> · {s.contactInfo}</span> : null}
                        </span>
                        <SalaryAdvanceBadge amount={s.advanceTaken} left={isTerminated} />
                      </span>
                    </Link>
                  </TableCell>
                  {showPropertyColumn ? (
                    <TableCell>
                      {rowPropertyId ? (
                        <Link
                          href={`/properties/${rowPropertyId}`}
                          className="text-muted-foreground hover:text-foreground hover:underline"
                        >
                          {rowPropertyName}
                        </Link>
                      ) : (
                        <Badge variant="outline" className="text-[0.65rem] text-muted-foreground">
                          {t("companyStaffLabel")}
                        </Badge>
                      )}
                    </TableCell>
                  ) : null}
                  <TableCell className="hidden font-mono text-muted-foreground 2xl:table-cell">
                    {formatDate(s.joinedAt, locale)}
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums">
                    {formatTaka(s.salaryAmount)}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground xl:table-cell">
                    {isTerminated ? "—" : paymentMethodLabel(t, s.paymentMethod)}
                  </TableCell>
                  <TableCell>
                    {isTerminated && !selectedMonth ? (
                      <div className="flex flex-col gap-0.5">
                        <Badge className="w-fit border-transparent bg-muted text-muted-foreground">
                          {t("filterFormer")}
                        </Badge>
                        {s.terminatedAt ? (
                          <span className="text-xs text-muted-foreground">
                            {formatDate(s.terminatedAt, locale)}
                          </span>
                        ) : null}
                        {s.overdueAmount > 0 ? (
                          <span className="text-xs font-medium text-destructive">{t("salaryStillOwed", { amount: formatTaka(s.overdueAmount) })}</span>
                        ) : null}
                      </div>
                    ) : isInactive && !selectedMonth ? (
                      <Badge className="w-fit border-transparent bg-muted text-muted-foreground">
                        {t("inactiveLabel")}
                      </Badge>
                    ) : (
                      <div className="flex flex-col gap-0.5">
                        <StatusPill status={payrollPillStatus(s.payrollStatus, s.payrollPastDue)} labels={payrollStatusLabels} />
                        {(s.pastDueMonthsCount > 1 || (s.payrollStatus === "PAID" && s.pastDueMonthsCount > 0)) ? (
                          <span className="text-xs font-medium text-destructive">
                            {t("monthsOverdueCount", { count: s.pastDueMonthsCount })}
                          </span>
                        ) : null}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="sticky right-0 bg-background text-right shadow-[inset_0_-1px_0_var(--border)]">
                    <div className="flex items-center justify-end gap-1.5">
                      {s.status === "ACTIVE" || (isTerminated && s.overdueAmount > 0) ? (
                        <RecordPayrollPaymentDialog
                          key={filter}
                          propertyId={rowPropertyId}
                          employeeId={s.id}
                          defaultAmount={selectedMonth ? s.overdueAmount : s.salaryAmount}
                          billingMonth={selectedMonth}
                          employeeName={s.name}
                          initialMode={!selectedMonth && s.overdueMonths.length > 0 && (filter === "overdue" || s.payrollStatus === "PAID") ? "overdue" : "cash"}
                          overdueMonths={s.overdueMonths}
                          advanceMonths={s.advanceMonths}
                          settled={s.overdueAmount <= 0 && (selectedMonth || isTerminated ? true : s.payrollStatus === "PAID" && s.advanceMonths.length === 0)}
                          returnTo={showPropertyColumn ? (selectedMonth ? `/employees?month=${selectedMonth}` : "/employees") : undefined}
                        />
                      ) : null}
                      <RowMenu>
                        <Button variant="ghost" nativeButton={false}
                          render={<Link href={`/employees/${s.id}/invoice${selectedMonth ? `?month=${selectedMonth}` : ""}`} />}>
                          <Printer className="size-3.5" />{t("salarySlipTitle")}
                        </Button>
                        {isTerminated ? null : (
                          <EmployeeActions
                            labelled
                            employeeId={s.id}
                            propertyId={rowPropertyId}
                            status={s.status}
                            owed={s.owedMonths}
                            paid={s.paidMonths}
                            joinedAt={dhakaISO(s.joinedAt)}
                            returnTo={showPropertyColumn ? "/employees" : undefined}
                          />
                        )}
                      </RowMenu>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="hidden 2xl:table-cell" />
              <TableCell colSpan={showPropertyColumn ? 2 : 1} className="text-right text-muted-foreground">
                {t("monthlyPayroll")}
              </TableCell>
              <TableCell className="text-right font-mono font-semibold tabular-nums">
                {formatTaka(payrollCost)}
              </TableCell>
              <TableCell className="hidden xl:table-cell" />
              <TableCell />
              <TableCell />
            </TableRow>
          </TableFooter>
        </Table>
      )}
    </div>
  );
}
