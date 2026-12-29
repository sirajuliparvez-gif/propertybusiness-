import { notFound } from "next/navigation";
import { getTranslations, getLocale } from "next-intl/server";
import { ArrowLeft, Phone, Building2, Printer } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { InitialAvatar } from "@/components/properties/initial-avatar";
import { SalaryAdvanceBadge } from "@/components/properties/salary-advance-badge";
import { StatusPill, payrollPillStatus } from "@/components/properties/status-pill";
import { SummaryCard } from "@/components/summary-card";
import { RecordPayrollPaymentDialog } from "@/components/properties/record-payroll-payment-dialog";
import { dhakaISO } from "@/lib/dhaka-time";
import { EmployeeActions } from "@/components/properties/employee-actions";
import { EditEmployeeDialog } from "@/components/properties/edit-employee-dialog";
import { getEmployeeProfile, getActiveProperties } from "@/lib/employees-data";
import { formatTaka, formatDate, monthLabel } from "@/lib/format";
import { paymentMethodLabel } from "@/lib/payment-method";

export default async function EmployeeProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const locale = await getLocale();
  const t = await getTranslations("Properties");
  const [employee, properties] = await Promise.all([getEmployeeProfile(id), getActiveProperties()]);
  if (!employee) notFound();

  const isTerminated = employee.status === "TERMINATED";
  const isInactive = employee.status === "INACTIVE";
  const payrollStatusLabels = { PAID: t("paid"), PARTIAL: t("pending"), PENDING: t("dueInPeriod"), UNPAID: t("overdueStatus") };
  const progressPct = employee.totalDue > 0 ? Math.min(100, Math.round((employee.totalPaid / employee.totalDue) * 100)) : 0;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon-sm" aria-label={t("staff")} render={<Link href="/employees" />} nativeButton={false}>
          <ArrowLeft className="size-4" />
        </Button>
        <span className="text-sm text-muted-foreground">
          {t("staff")} / {employee.displayId}
        </span>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border bg-card p-5">
        <div className="flex items-center gap-4">
          <InitialAvatar name={employee.name} className="size-14 text-lg" />
          <div>
            <p className="text-xs text-muted-foreground">
              {employee.role}
            </p>
            <h1 className="text-xl font-bold tracking-tight">{employee.name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {employee.contactInfo ? (
                <span className="inline-flex items-center gap-1 rounded-full border bg-card px-2.5 py-1 text-xs font-mono">
                  <Phone className="size-3" />
                  {employee.contactInfo}
                </span>
              ) : null}
              {employee.propertyId ? (
                <Link
                  href={`/properties/${employee.propertyId}`}
                  className="inline-flex items-center gap-1 rounded-full border bg-card px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
                >
                  <Building2 className="size-3" />
                  {employee.propertyName}
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border bg-card px-2.5 py-1 text-xs text-muted-foreground">
                  <Building2 className="size-3" />
                  {t("companyStaffLabel")}
                </span>
              )}
              {isTerminated ? (
                <Badge className="border-transparent bg-muted text-muted-foreground">
                  {t("filterFormer")}
                </Badge>
              ) : isInactive ? (
                <Badge className="border-transparent bg-muted text-muted-foreground">
                  {t("inactiveLabel")}
                </Badge>
              ) : (
                <StatusPill status={payrollPillStatus(employee.payrollStatus, employee.payrollPastDue)} labels={payrollStatusLabels} />
              )}
              <SalaryAdvanceBadge amount={employee.advanceTaken} left={isTerminated} />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" render={<Link href={`/employees/${employee.id}/invoice`} />} nativeButton={false}>
            <Printer className="size-3.5" />
            {t("salarySlipTitle")}
          </Button>
          <EditEmployeeDialog
            employeeId={employee.id}
            propertyId={employee.propertyId}
            properties={properties}
            name={employee.name}
            contactInfo={employee.contactInfo}
            nidNumber={employee.nidNumber}
            role={employee.role}
            salaryAmount={employee.salaryAmount}
            notes={employee.notes}
            returnTo={`/employees/${employee.id}`}
          />
          {!isTerminated || employee.remaining > 0 ? (
            <>
              <RecordPayrollPaymentDialog
                propertyId={employee.propertyId}
                employeeId={employee.id}
                defaultAmount={employee.salaryAmount}
                overdueMonths={employee.overdueMonths}
                advanceMonths={employee.advanceMonths}
                settled={employee.payrollStatus === "PAID" && employee.remaining <= 0 && employee.advanceMonths.length === 0}
                canPickMonth={!isInactive}
                returnTo={`/employees/${employee.id}`}
              />
            </>
          ) : null}
        </div>
      </div>

      <SummaryCard
        label={t(isTerminated && employee.remaining > 0 ? "salaryOwedToFormer" : "remaining")}
        value={formatTaka(employee.remaining)}
        tone={employee.remaining > 0 ? "destructive" : "success"}
        progress={employee.totalDue > 0 ? { pct: progressPct, label: t("payrollSummary") } : undefined}
        note={employee.onTimeRate != null ? `${t("onTimeRate")}: ${employee.onTimeRate}%` : undefined}
        items={[
          { label: t("salary"), value: formatTaka(employee.salaryAmount), hint: t("perMonth") },
          { label: t("salaryPaidTotal"), value: formatTaka(employee.totalPaid), tone: "success" },
          ...(employee.advanceTaken > 0 ? [{ label: t(isTerminated ? "salaryAdvanceToReturn" : "salaryAdvance"), value: formatTaka(employee.advanceTaken) }] : []),
        ]}
      />

      {employee.advancePayments.length > 0 ? (
        <Card>
          <CardHeader><CardTitle className="text-base">{t(isTerminated ? "salaryAdvanceToReturn" : "salaryAdvance")}</CardTitle></CardHeader>
          <CardContent>
            <ul className="divide-y">
              {employee.advancePayments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{monthLabel(p.month, locale)}</p>
                    <p className="text-xs text-muted-foreground">{paymentMethodLabel(t, p.method)}{p.paidAt ? ` · ${formatDate(p.paidAt, locale)}` : ""}</p>
                  </div>
                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <p className="text-sm font-semibold">{formatTaka(p.amountPaid)}</p>
                    {p.amountLeft > 0 ? <p className="text-xs text-muted-foreground">{t("salaryAdvanceRest", { amount: formatTaka(p.amountLeft) })}</p> : null}
                  </div>
                </li>
              ))}
            </ul>
            {isTerminated ? <p className="border-t pt-2.5 text-sm text-muted-foreground">{t("terminateReturnHint")}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t("payrollHistorySection")} · {employee.payments.length} {t("months")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {employee.payments.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t("noPayrollPayments")}</p>
          ) : (
            <>
            <Card className="overflow-hidden p-0 md:hidden">
              <ul className="divide-y">
                {employee.payments.map((p) => (
                  <li
                    key={p.id}
                    className={`flex items-center gap-3 px-4 py-3 ${p.pastDue ? "bg-destructive/5" : ""}`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{monthLabel(p.month, locale)}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {p.isVirtual ? t("noSalaryPaidYet") : paymentMethodLabel(t, p.method)}
                        {p.paidAt ? ` · ${formatDate(p.paidAt, locale)}` : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      {p.amountLeft > 0 ? (
                        <p className={`font-mono text-sm font-semibold tabular-nums ${p.pastDue ? "text-destructive" : "text-warning"}`}>
                          {t("monthLeft", { amount: formatTaka(p.amountLeft) })}
                        </p>
                      ) : null}
                      {p.amountPaid > 0 || p.amountLeft === 0 ? (
                        <p className="font-mono text-sm font-semibold tabular-nums">{formatTaka(p.amountPaid)}</p>
                      ) : null}
                      <StatusPill status={payrollPillStatus(p.status, p.pastDue)} labels={payrollStatusLabels} />
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
            <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("monthColumn")}</TableHead>
                  <TableHead className="text-right">{t("amount")}</TableHead>
                  <TableHead>{t("paymentMethod")}</TableHead>
                  <TableHead>{t("salaryPaidDate")}</TableHead>
                  <TableHead>{t("status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {employee.payments.map((p) => (
                  <TableRow key={p.id} className={p.pastDue ? "bg-destructive/5" : undefined}>
                    <TableCell>{monthLabel(p.month, locale)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {p.amountLeft > 0 ? (
                        <span className={`block font-semibold ${p.pastDue ? "text-destructive" : "text-warning"}`}>
                          {t("monthLeft", { amount: formatTaka(p.amountLeft) })}
                        </span>
                      ) : null}
                      {p.amountPaid > 0 || p.amountLeft === 0 ? formatTaka(p.amountPaid) : null}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {p.isVirtual ? <span className="text-xs italic">{t("noSalaryPaidYet")}</span> : paymentMethodLabel(t, p.method)}
                    </TableCell>
                    <TableCell className="font-mono text-muted-foreground">
                      {p.paidAt ? formatDate(p.paidAt, locale) : "—"}
                    </TableCell>
                    <TableCell>
                      <StatusPill status={payrollPillStatus(p.status, p.pastDue)} labels={payrollStatusLabels} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </div>
            </>
          )}
        </CardContent>
      </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("employeeInfo")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            {employee.nidNumber ? (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{t("nidNumber")}</span>
                <span className="font-mono font-medium">{employee.nidNumber}</span>
              </div>
            ) : null}
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">{t("joined")}</span>
              <span className="font-mono font-medium tabular-nums">{formatDate(employee.joinedAt, locale)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">{t("duration")}</span>
              <span className="font-mono font-medium tabular-nums">{employee.durationMonths} {t("months")}</span>
            </div>
            {isTerminated && employee.terminatedAt ? (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{t("terminatedOn")}</span>
                <span className="font-mono font-medium tabular-nums">
                  {formatDate(employee.terminatedAt, locale)}
                </span>
              </div>
            ) : null}
            {employee.notes ? (
              <div className="border-t pt-1.5">
                <span className="text-muted-foreground">{t("notes")}</span>
                <p className="mt-0.5 font-medium">{employee.notes}</p>
              </div>
            ) : null}
            {!isTerminated ? (
              <div className="mt-3 border-t pt-3">
                <EmployeeActions
                  labelled
                  employeeId={employee.id}
                  propertyId={employee.propertyId}
                  status={employee.status}
                  owed={employee.overdueMonths}
                  paid={employee.paidMonths}
                  joinedAt={dhakaISO(employee.joinedAt)}
                  returnTo={`/employees/${employee.id}`}
                />
              </div>
            ) : null}
          </CardContent>
        </Card>
    </div>
  );
}
