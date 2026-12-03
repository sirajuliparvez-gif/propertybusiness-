"use client";

import { useMemo, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Printer } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { InitialAvatar } from "@/components/properties/initial-avatar";
import { StatusPill, isRentSettled, payrollPillStatus } from "@/components/properties/status-pill";
import { EmployeeActions } from "@/components/properties/employee-actions";
import { RecordPayrollPaymentDialog } from "@/components/properties/record-payroll-payment-dialog";
import { formatTaka, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AllStaffData } from "@/lib/employees-data";
import type { PropertyDetail } from "@/lib/properties-data";

type Filter = "all" | "paid" | "overdue" | "inactive" | "former";

export function MobileStaffList({
  staff,
  propertyId,
  selectedMonth,
}: {
  staff: PropertyDetail["staff"] | AllStaffData["staff"];
  // Set on the per-property page (single-property staff list, no per-row
  // propertyId/propertyName) so the payroll dialog still knows which
  // property it's recording against — mirrors StaffTable's own `propertyId` prop.
  propertyId?: string;
  selectedMonth?: string;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const [filter, setFilter] = useState<Filter>("all");

  const payrollStatusLabels = { PAID: t("paid"), PARTIAL: t("pending"), PENDING: t("dueInPeriod"), UNPAID: t("overdueStatus") };

  const filtered = useMemo(() => {
    if (filter === "paid") return staff.filter((s) => (selectedMonth || s.status === "ACTIVE") && isRentSettled(s.payrollStatus, s.overdueAmount));
    if (filter === "overdue") return staff.filter((s) => (selectedMonth || s.status === "ACTIVE") && s.pastDueAmount > 0);
    if (filter === "inactive") return staff.filter((s) => s.status === "INACTIVE");
    if (filter === "former") return staff.filter((s) => s.status === "TERMINATED");
    return staff;
  }, [staff, filter, selectedMonth]);

  if (staff.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground md:hidden">{t("noStaff")}</p>;
  }

  const filters: { key: Filter; label: string }[] = [
    { key: "all", label: t("filterAll") },
    { key: "paid", label: t("filterPaid") },
    { key: "overdue", label: t("filterOverdue") },
    { key: "inactive", label: t("filterInactive") },
    { key: "former", label: t("filterFormer") },
  ];

  return (
    <div className="flex flex-col gap-3 md:hidden">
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

      {filtered.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("noStaff")}</p>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((s) => {
            const isInactive = s.status === "INACTIVE";
            const isTerminated = s.status === "TERMINATED";
            const rowPropertyId = propertyId ?? (s as { propertyId?: string | null }).propertyId ?? null;
            const rowPropertyName = (s as { propertyName?: string | null }).propertyName;
            return (
              <Card key={s.id} className={cn("p-0", isInactive || isTerminated ? "opacity-60" : undefined)}>
                <Link
                  href={`/employees/${s.id}`}
                  className="flex items-center gap-3 p-4 transition-colors active:bg-muted/60"
                >
                  <InitialAvatar name={s.name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{s.name}</p>
                    <p className="line-clamp-2 text-xs text-muted-foreground">
                      {s.role}
                      {propertyId
                        ? ""
                        : rowPropertyId
                          ? ` · ${rowPropertyName}`
                          : ` · ${t("companyStaffLabel")}`}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-sm font-semibold tabular-nums">
                      {formatTaka(s.salaryAmount)}
                    </p>
                    {isTerminated && !selectedMonth ? (
                      <Badge className="border-transparent bg-muted text-muted-foreground">
                        {t("filterFormer")}
                      </Badge>
                    ) : isInactive && !selectedMonth ? (
                      <Badge className="border-transparent bg-muted text-muted-foreground">
                        {t("inactiveLabel")}
                      </Badge>
                    ) : (
                      <>
                        <StatusPill status={payrollPillStatus(s.payrollStatus, s.payrollPastDue)} labels={payrollStatusLabels} />
                        {s.pastDueMonthsCount > 1 ? (
                          <p className="text-xs font-medium text-destructive">
                            {t("monthsOverdueCount", { count: s.pastDueMonthsCount })}
                          </p>
                        ) : null}
                      </>
                    )}
                  </div>
                </Link>
                {isTerminated && !selectedMonth && s.terminatedAt ? (
                  <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                    {formatDate(s.terminatedAt, locale)}
                  </p>
                ) : (
                  <div className="flex items-center justify-end gap-1.5 border-t px-4 py-2">
                    <Button
                      variant="outline"
                      size="icon-sm"
                      title={t("salarySlipTitle")}
                      render={<Link href={`/employees/${s.id}/invoice${selectedMonth ? `?month=${selectedMonth}` : ""}`} />}
                      nativeButton={false}
                      className="border-primary/40 text-primary hover:bg-primary/10"
                    >
                      <Printer className="size-3.5" />
                      <span className="sr-only">{t("salarySlipTitle")}</span>
                    </Button>
                    {s.status === "ACTIVE" ? (
                      <RecordPayrollPaymentDialog
                        key={filter}
                        propertyId={rowPropertyId}
                        employeeId={s.id}
                        defaultAmount={selectedMonth ? s.overdueAmount : s.salaryAmount}
                        billingMonth={selectedMonth}
                        employeeName={s.name}
                        initialMode={!selectedMonth && s.overdueMonths.length > 0 && (filter === "overdue" || s.payrollStatus === "PAID") ? "overdue" : "cash"}
                        overdueMonths={s.overdueMonths}
                        settled={s.overdueAmount <= 0 && (Boolean(selectedMonth) || s.payrollStatus === "PAID")}
                        returnTo={!propertyId ? (selectedMonth ? `/employees?month=${selectedMonth}` : "/employees") : undefined}
                        iconOnly={Boolean(propertyId)}
                      />
                    ) : null}
                    <EmployeeActions
                      employeeId={s.id}
                      propertyId={rowPropertyId}
                      status={s.status}
                      returnTo={propertyId ? undefined : "/employees"}
                    />
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
