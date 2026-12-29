import { adjustmentReason } from "@/lib/adjustment-reason";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import {
  ArrowLeft,
  Phone,
  Building2,
  Wallet,
  FileText,
  Printer,
  History,
  ChevronDown,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { InitialAvatar } from "@/components/properties/initial-avatar";
import { remainingAmount } from "@/lib/payment-progress";
import { StatusPill, isRentSettled, rentPillStatus } from "@/components/properties/status-pill";
import { SummaryCard } from "@/components/summary-card";
import { VacateTenantDialog } from "@/components/properties/vacate-tenant-dialog";
import { MoveOutAllDialog } from "@/components/properties/move-out-all-dialog";
import { prisma } from "@/lib/prisma";
import { ShiftTenantDialog } from "@/components/properties/shift-tenant-dialog";
import { ReactivateLeaseButton } from "@/components/properties/reactivate-lease-button";
import { SettleDepositDialog } from "@/components/properties/settle-deposit-dialog";
import { EditMoveOutDateDialog } from "@/components/properties/edit-move-out-date-dialog";
import { getCurrentUser } from "@/lib/auth/session";
import { ChangeTenantRentDialog } from "@/components/properties/change-tenant-rent-dialog";
import { EditTenantDialog } from "@/components/properties/edit-tenant-dialog";
import { AdjustDepositDialog } from "@/components/properties/adjust-deposit-dialog";
import { RecordTenantRentPaymentDialog } from "@/components/properties/record-tenant-rent-payment-dialog";
import { isBillReady } from "@/lib/rent-bill-ready";
import { PrintBillButton, TakeMoneyButton } from "@/components/properties/rent-bill-row-actions";
import { MergeTenantDialog } from "@/components/properties/merge-tenant-dialog";
import { EditRentPaymentDialog } from "@/components/properties/edit-rent-payment-dialog";
import { ReversePaymentButton } from "@/components/properties/reverse-payment-button";
import { AdminOnly } from "@/components/admin-only";
import { DeleteRentPaymentButton } from "@/components/properties/delete-rent-payment-button";
import { AddRentArrearsDialog } from "@/components/properties/add-rent-arrears-dialog";
import { CorrectHistoricalRentDialog } from "@/components/properties/correct-historical-rent-dialog";
import { TenantUtilityDefaultsDialog } from "@/components/properties/tenant-utility-defaults-dialog";
import { UtilityBillsTable } from "@/components/properties/utility-bills-table";
import { MobileUtilityBillsList } from "@/components/mobile/mobile-utility-bills-list";
import { getPersonLeases, getTenantProfile } from "@/lib/tenants-data";
import { getRentPaidThrough, getRentTakenThisMonth } from "@/lib/rent-paid-through-data";
import { formatTaka, formatDate, monthLabel } from "@/lib/format";
import { paymentMethodLabel } from "@/lib/payment-method";
import { dhakaISO, dhakaTodayISO } from "@/lib/dhaka-time";
import { earliestRentChangeMonth } from "@/lib/rent-terms";
import { previousPaymentMonth } from "@/lib/payment-month";
import { cn } from "@/lib/utils";
import { RememberVisit } from "@/lib/recent-pages";

export default async function TenantProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const t = await getTranslations("Properties");
  const history = await getTranslations("TenantHistory");
  const locale = await getLocale();
  const [tenant, currentUser] = await Promise.all([getTenantProfile(id), getCurrentUser()]);
  if (!tenant) notFound();
  // Units this tenant still rents in this market; with more than one, they can all be emptied at once.
  const activeUnitCount = tenant.leaseStatus === "ACTIVE"
    ? await prisma.tenantLease.count({
        where: { tenantId: tenant.tenantId, status: "ACTIVE", unit: { unitType: { propertyId: tenant.propertyId } } },
      })
    : 0;

  const isFormer = tenant.leaseStatus !== "ACTIVE";
  const currentMonth = dhakaTodayISO().slice(0, 7);
  // For the money button (not shown for a former tenant): how far it is paid, and rent already
  // taken this month. Loaded together with every shop this person has rented, in any market, so
  // one person is read on one page.
  const [paidThroughByLease, takenByLease, personLeases, lastPrint, readyBill] = await Promise.all([
    isFormer ? null : getRentPaidThrough([tenant.id]),
    isFormer ? null : getRentTakenThisMonth([tenant.id]),
    getPersonLeases(tenant.tenantId),
    // This month's bill, for the print button: printed already, or saved and waiting.
    prisma.rentBillPrint.findFirst({ where: { tenantLeaseId: tenant.id, month: currentMonth }, orderBy: { revision: "desc" }, select: { revision: true, printedAt: true } }),
    prisma.rentBillReady.findUnique({ where: { tenantLeaseId_month: { tenantLeaseId: tenant.id, month: currentMonth } }, select: { preparedAt: true } }),
  ]);
  const paidThrough = paidThroughByLease?.[tenant.id] ?? null;
  const rentTakenThisMonth = takenByLease?.[tenant.id] ?? [];
  // What someone who has left still owes. Without a move-out day only the written months count.
  const formerDues = isFormer
    ? tenant.overdueMonths.filter((entry) => tenant.movedOutAt || tenant.endDate || entry.rentPaymentId).map(({ month, gap }) => ({ month, gap }))
    : [];
  // Rent left behind on a shop this person has given up: easy to miss from the new shop's page.
  const oldShopDues = personLeases.filter((lease) => lease.left && lease.due > 0 && lease.id !== tenant.id);
  // This month can be paid while an earlier one is not; the label under the name says both.
  const olderDue = tenant.overdueMonths.filter((entry) => entry.month < currentMonth).reduce((sum, entry) => sum + entry.gap, 0);
  // Rate rows are ordered by effective month in the tenant profile query.
  const rentHistory = tenant.rentRates.flatMap((rate, index, rates) => {
    const previousRent = rates[index - 1]?.monthlyRentAmount;
    if (previousRent === rate.monthlyRentAmount) return [];
    return [{ ...rate, previousRent }];
  });
  const previousMonth = previousPaymentMonth(dhakaTodayISO().slice(0, 7));
  const leaseStartMonth = dhakaISO(tenant.startDate).slice(0, 7);
  const previousPayment = tenant.payments.find((payment) => payment.month === previousMonth);
  const previousMonthSettled = previousPayment
    ? isRentSettled(previousPayment.status, Math.max(0, previousPayment.dueAmount - previousPayment.paidAmount))
    : false;
  const hasDownpaymentHistory =
    tenant.initialDownpaymentAmount > 0 ||
    tenant.currentDownpaymentBalance > 0 ||
    tenant.downpaymentAdjustments.length > 0;
  // Beside the rent, which is all "still due" counts.
  const billsDue = tenant.utilityBills.reduce((sum, bill) => sum + (bill.paidByCompany ? 0 : remainingAmount(bill.amount, bill.paidAmount)), 0);
  const onTimeMonths =
    tenant.onTimeRate != null ? Math.round((tenant.onTimeRate / 100) * tenant.trackedMonths) : 0;
  const rentStatusLabels = {
    PAID: t("paid"),
    PARTIAL: t("pending"),
    UNPAID: t("overdueStatus"),
    PENDING: t("dueInPeriod"),
    ADJUSTED_FROM_DOWNPAYMENT: t("paid"),
  };
  // What is still to come for one month; an unpaid month used to show just "৳0".
  const monthLeft = (p: (typeof tenant.payments)[number]) =>
    p.status === "PAID" || p.status === "ADJUSTED_FROM_DOWNPAYMENT" ? 0 : Math.max(0, p.dueAmount - p.paidAmount);
  // A wrong deduction from the advance can go back into it until the tenant leaves.
  // A month can be paid partly in money and partly out of the advance: name both.
  const paidHow = (p: { method: string | null; fromAdvance: boolean }) =>
    p.fromAdvance ? [p.method ? paymentMethodLabel(t, p.method) : null, t("adjustedFromDownpayment")].filter(Boolean).join(", ") : paymentMethodLabel(t, p.method);
  const canPutBack = !isFormer && currentUser?.role === "ADMIN";
  // Each payment of a month paid in several goes; an admin can take back just the wrong one.
  const instalmentList = (month: string, parts: { id: string; amount: number; date: Date }[]) =>
    parts.length ? (
      <ul className="font-sans text-xs font-normal text-muted-foreground">
        {parts.map((part) => {
          const text = `${formatTaka(part.amount)} · ${formatDate(part.date, locale)}`;
          return (
            <li key={part.id} className="flex items-center gap-1 md:justify-end">
              {text}
              {currentUser?.role === "ADMIN" ? (
                <ReversePaymentButton transactionId={part.id} kind="rent" compact detail={`${monthLabel(month, locale)}: ${text}`} />
              ) : null}
            </li>
          );
        })}
      </ul>
    ) : null;
  const progressPct = tenant.totalDue > 0 ? Math.min(100, Math.round((tenant.totalPaid / tenant.totalDue) * 100)) : 0;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4">
      <RememberVisit kind="tenant" href={`/tenants/${id}`} label={tenant.tenantName}
        detail={`${tenant.propertyName} · ${tenant.unitLabel}`} />
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("backToTenants")}
          render={<Link href="/tenants" />}
          nativeButton={false}
        >
          <ArrowLeft className="size-4" />
        </Button>
        <span className="text-sm text-muted-foreground">
          {t("tenants")} / {tenant.displayId}
        </span>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border bg-card p-4 sm:p-5">
        <div className="flex items-center gap-4">
          <InitialAvatar name={tenant.tenantName} className="size-14 text-lg" />
          <div>
            {tenant.occupation ? <p className="text-xs text-muted-foreground">{tenant.occupation}</p> : null}
            <h1 className="text-xl font-bold tracking-tight">{tenant.tenantName}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {tenant.contactInfo ? (
                <span className="inline-flex items-center gap-1 rounded-full border bg-card px-2.5 py-1 text-xs font-mono">
                  <Phone className="size-3" />
                  {tenant.contactInfo}
                </span>
              ) : null}
              <Link
                href={`/properties/${tenant.propertyId}`}
                className="inline-flex items-center gap-1 rounded-full border bg-card px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
              >
                <Building2 className="size-3" />
                {tenant.propertyName} · {tenant.unitLabel}
              </Link>
              {isFormer ? (
                <Badge className="border-transparent bg-muted text-muted-foreground">
                  {t("vacatedLabel")}
                </Badge>
              ) : (
                <>
                  {olderDue > 0 ? (
                    <Badge className="border-transparent bg-destructive/15 text-destructive">{t("tenantOlderDue", { amount: formatTaka(olderDue) })}</Badge>
                  ) : null}
                  <StatusPill status={rentPillStatus(tenant.rentStatus, tenant.rentPastDue)}
                    labels={olderDue > 0 ? { ...rentStatusLabels, PAID: t("tenantThisMonthPaid"), ADJUSTED_FROM_DOWNPAYMENT: t("tenantThisMonthPaid") } : rentStatusLabels} />
                </>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isFormer ? <TakeMoneyButton leaseId={tenant.id} month={currentMonth} primary paidThrough={paidThrough} rentTakenThisMonth={rentTakenThisMonth} /> : formerDues.length ? (
            // Someone who has left pays what is still owed in the same form.
            <TakeMoneyButton leaseId={tenant.id} month={currentMonth} primary />
          ) : null}
          {isFormer ? (
            <Button variant="outline" render={<Link href={`/tenants/${tenant.id}/invoice`} />} nativeButton={false}>
              <Printer className="size-3.5" />
              {t("invoicePrintBill")}
            </Button>
          ) : (
            <PrintBillButton leaseId={tenant.id} month={currentMonth} revision={lastPrint?.revision ?? 0}
              ready={isBillReady(readyBill?.preparedAt, lastPrint?.printedAt)} />
          )}
          <EditTenantDialog
            leaseId={tenant.id}
            tenantId={tenant.tenantId}
            tenantName={tenant.tenantName}
            contactInfo={tenant.contactInfo}
            occupation={tenant.occupation}
            tenantType={tenant.tenantType}
            nidNumber={tenant.nidNumber}
            businessRegistrationNumber={tenant.businessRegistrationNumber}
            monthlyRentAmount={tenant.configuredMonthlyRentAmount}
            rentEffectiveMonth={tenant.latestRentEffectiveMonth}
            initialDownpaymentAmount={tenant.initialDownpaymentAmount}
            currentDownpaymentBalance={tenant.currentDownpaymentBalance}
            serviceChargeType={tenant.configuredServiceChargeType}
            serviceChargeValue={tenant.configuredServiceChargeValue}
            notes={tenant.notes}
            returnTo={`/tenants/${tenant.id}`}
          />
        </div>
      </div>

      {oldShopDues.length ? (
        <ul className="grid gap-2" aria-label={t("oldShopDueTitle")}>
          {oldShopDues.map((lease) => (
            <li key={lease.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3">
              <p className="text-sm">
                <span className="font-semibold">{t("oldShopDueTitle")}: {formatTaka(lease.due)}</span>
                <span className="block text-muted-foreground">
                  {lease.propertyName} · {lease.unitLabel}{lease.endedAt ? ` · ${t("personShopsLeftOn", { date: formatDate(lease.endedAt, locale) })}` : ""}
                </span>
              </p>
              <Button variant="outline" size="sm" render={<Link href={`/tenants/${lease.id}`} />} nativeButton={false}>{t("oldShopDueOpen")}</Button>
            </li>
          ))}
        </ul>
      ) : null}

      <SummaryCard
        label={t("remaining")}
        value={formatTaka(tenant.remaining)}
        tone={tenant.remaining > 0 ? "destructive" : "success"}
        progress={tenant.totalDue > 0 ? { pct: progressPct, label: t("paymentProgressLabel") } : undefined}
        note={tenant.onTimeRate != null
          ? `${t("onTimeRate")}: ${t("onTimeMonthsSummary", { onTime: onTimeMonths, total: tenant.trackedMonths })}`
          : undefined}
        items={[
          { label: t("leaseMonthlyRent"), value: formatTaka(tenant.monthlyRentAmount + tenant.serviceChargeAmount) },
          {
            label: t("totalPaid"),
            value: formatTaka(tenant.totalPaid),
            tone: "success",
            hint: tenant.advancePaid > 0 ? t("advancePaidHint", { amount: formatTaka(tenant.advancePaid) }) : undefined,
          },
          ...(billsDue > 0 ? [{ label: t("rentBillUtilityDues"), value: formatTaka(billsDue), tone: "destructive" as const }] : []),
          ...(hasDownpaymentHistory ? [{ label: t("advanceLeftShort"), value: formatTaka(tenant.currentDownpaymentBalance) }] : []),
        ]}
      />

      <Card id="payment-history" className="scroll-mt-20">
        <CardHeader>
          <CardTitle className="text-base">
            {t("paymentHistorySection")} · {tenant.payments.length} {t("months")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {tenant.advanceMonths.length ? (
            <section className="mb-4 rounded-lg border border-success/40 bg-success/5 px-3 py-2.5 text-sm" aria-label={t("advancePaidTitle")}>
              <p className="font-semibold">{t("advancePaidTitle")} · {formatTaka(tenant.advancePaid)}</p>
              <ul className="mt-1.5 grid gap-1">
                {tenant.advanceMonths.map((row) => (
                  <li key={row.month} className="flex flex-wrap items-center justify-between gap-x-3">
                    <span>{monthLabel(row.month, locale)}</span>
                    <span className="flex items-center gap-1 tabular-nums">
                      {row.paidAmount >= row.dueAmount
                        ? t("advancePaidFull", { amount: formatTaka(row.paidAmount) })
                        : t("advancePaidPart", { amount: formatTaka(row.paidAmount), left: formatTaka(row.dueAmount - row.paidAmount) })}
                      {row.editable ? (
                        <AdminOnly>
                          <DeleteRentPaymentButton paymentId={row.id} month={row.month} tenantLeaseId={tenant.id} returnTo={`/tenants/${tenant.id}`} />
                        </AdminOnly>
                      ) : null}
                    </span>
                    {row.installments.length ? <div className="basis-full">{instalmentList(row.month, row.installments)}</div> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {tenant.payments.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t("noRentPayments")}</p>
          ) : (
            <>
            <Card className="overflow-hidden p-0 md:hidden">
              <ul className="divide-y">
                {tenant.payments.map((p) => (
                  <li
                    key={p.id}
                    className={`flex flex-col gap-1.5 px-4 py-3 ${p.pastDue ? "bg-destructive/5" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{monthLabel(p.month, locale)}</p>
                        <p className="text-xs text-muted-foreground">
                          {p.isVirtual
                            ? t("noRecordYet")
                            : paidHow(p)}
                          {p.paidAt ? ` · ${formatDate(p.paidAt, locale)}` : ""}
                        </p>
                      </div>
                      <div className="shrink-0 text-right font-mono text-sm font-semibold tabular-nums">
                        {monthLeft(p) > 0 ? <p className={p.pastDue ? "text-destructive" : "text-warning"}>{t("monthLeft", { amount: formatTaka(monthLeft(p)) })}</p> : null}
                        {p.paidAmount > 0 || monthLeft(p) <= 0 ? <p>{formatTaka(p.paidAmount)}</p> : null}
                      </div>
                    </div>
                    {instalmentList(p.month, p.installments)}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <StatusPill status={rentPillStatus(p.status, p.pastDue)} labels={rentStatusLabels} />
                      <div className="flex items-center gap-2">
                        {p.editable && p.transactionAmount != null && p.transactionDate ? (
                          <>
                            <EditRentPaymentDialog
                              leaseStartMonth={leaseStartMonth}
                              payment={{
                                id: p.id,
                                month: p.month,
                                amount: p.transactionAmount,
                                dueAmount: p.dueAmount,
                                date: p.transactionDate,
                                method: p.transactionMethod,
                              }}
                              tenantLeaseId={tenant.id}
                              returnTo={`/tenants/${tenant.id}`}
                            />
                            <AdminOnly>
                              <DeleteRentPaymentButton
                                paymentId={p.id}
                                month={p.month}
                                tenantLeaseId={tenant.id}
                                returnTo={`/tenants/${tenant.id}`}
                              />
                            </AdminOnly>
                          </>
                        ) : null}
                      </div>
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
                  <TableHead>{t("paidDate")}</TableHead>
                  <TableHead>{t("status")}</TableHead>
                  <TableHead className="text-right">{t("actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tenant.payments.map((p) => (
                  <TableRow key={p.id} className={p.isVirtual ? "bg-destructive/5" : undefined}>
                    <TableCell>{monthLabel(p.month, locale)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {monthLeft(p) > 0 ? <span className={cn("block font-semibold", p.pastDue ? "text-destructive" : "text-warning")}>{t("monthLeft", { amount: formatTaka(monthLeft(p)) })}</span> : null}
                      {p.paidAmount > 0 || monthLeft(p) <= 0 ? formatTaka(p.paidAmount) : null}
                      {instalmentList(p.month, p.installments)}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {p.isVirtual ? (
                        <span className="text-xs italic">{t("noRecordYet")}</span>
                      ) : (
                        paidHow(p)
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-muted-foreground">
                      {p.paidAt ? formatDate(p.paidAt, locale) : "—"}
                    </TableCell>
                    <TableCell>
                      <StatusPill status={rentPillStatus(p.status, p.pastDue)} labels={rentStatusLabels} />
                    </TableCell>
                    <TableCell className="text-right">
                      {p.editable && p.transactionAmount != null && p.transactionDate ? (
                        <div className="flex items-center justify-end gap-1">
                          <EditRentPaymentDialog
                            leaseStartMonth={leaseStartMonth}
                            payment={{
                              id: p.id,
                              month: p.month,
                              amount: p.transactionAmount,
                              dueAmount: p.dueAmount,
                              date: p.transactionDate,
                              method: p.transactionMethod,
                            }}
                            tenantLeaseId={tenant.id}
                            returnTo={`/tenants/${tenant.id}`}
                          />
                          <AdminOnly>
                            <DeleteRentPaymentButton
                              paymentId={p.id}
                              month={p.month}
                              tenantLeaseId={tenant.id}
                              returnTo={`/tenants/${tenant.id}`}
                            />
                          </AdminOnly>
                        </div>
                      ) : null}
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

      {personLeases.length > 1 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("personShopsTitle", { count: personLeases.length })}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {personLeases.map((lease) => {
                const here = lease.id === tenant.id;
                const { left, endedAt, rent } = lease;
                return (
                  <li key={lease.id}>
                    <Link
                      href={`/tenants/${lease.id}`}
                      aria-current={here ? "page" : undefined}
                      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-md px-2 py-2.5 text-sm hover:bg-muted ${here ? "bg-primary/8 font-semibold" : ""}`}
                    >
                      <span className="flex items-center gap-2">
                        <Building2 className="size-4 text-muted-foreground" />
                        {lease.propertyName} · <span className="font-mono">{lease.unitLabel}</span>
                        {here ? <Badge variant="outline">{t("personShopsHere")}</Badge> : null}
                      </span>
                      <span className="flex items-center gap-2 tabular-nums text-muted-foreground">
                        {lease.due > 0 ? <span className="font-semibold text-destructive">{t("tenantDueNow", { amount: formatTaka(lease.due) })}</span> : null}
                        {rent > 0 && !left ? <span>{t("personShopsRent", { amount: formatTaka(rent) })}</span> : null}
                        {left ? (
                          <Badge className="border-transparent bg-muted text-muted-foreground">
                            {endedAt ? t("personShopsLeftOn", { date: formatDate(endedAt, locale) }) : t("vacatedLabel")}
                          </Badge>
                        ) : (
                          <Badge className="border-transparent bg-success/15 text-success">{t("personShopsActive")}</Badge>
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {/* Everything but the three everyday buttons, out of the way until asked for. */}
      <details className="group rounded-lg border bg-muted/30 px-4 py-3">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
          {t("moreTenantActions")}
        </summary>
        <div className="mt-3 grid gap-4">
          {!isFormer ? (
            <>
              <div className="grid gap-2">
                <p className="text-xs font-semibold text-muted-foreground">{t("rentAccountTools")}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <ChangeTenantRentDialog
                    leaseId={tenant.id}
                    currentRent={tenant.monthlyRentAmount}
                    configuredRent={tenant.configuredMonthlyRentAmount}
                    earliestMonth={earliestRentChangeMonth(dhakaTodayISO(), tenant.latestRentEffectiveMonth)}
                  />
                  {leaseStartMonth <= previousMonth ? (
                    <AddRentArrearsDialog
                      tenantLeaseId={tenant.id}
                      monthlyDueAmount={tenant.monthlyRentAmount + tenant.serviceChargeAmount}
                      leaseStartMonth={leaseStartMonth}
                      returnTo={`/tenants/${tenant.id}`}
                    />
                  ) : null}
                  <CorrectHistoricalRentDialog
                    tenantLeaseId={tenant.id}
                    leaseStartMonth={leaseStartMonth}
                    currentMonthlyRent={tenant.monthlyRentAmount}
                    returnTo={`/tenants/${tenant.id}`}
                  />
                </div>
              </div>
              <div className="grid gap-2">
                <p className="text-xs font-semibold text-muted-foreground">{t("shopActions")}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <ShiftTenantDialog
                    leaseId={tenant.id}
                    propertyId={tenant.propertyId}
                    tenantName={tenant.tenantName}
                    currentDownpaymentBalance={tenant.currentDownpaymentBalance}
                    dues={tenant.overdueMonths}
                    startDate={tenant.startDate}
                  />
                  <VacateTenantDialog
                    leaseId={tenant.id}
                    propertyId={tenant.propertyId}
                    tenantName={tenant.tenantName}
                    unitLabel={tenant.unitLabel}
                    currentDownpaymentBalance={tenant.currentDownpaymentBalance}
                    dues={tenant.overdueMonths}
                    startDate={tenant.startDate}
                    returnTo="/tenants"
                  />
                  {activeUnitCount > 1 ? (
                    <MoveOutAllDialog
                      tenantId={tenant.tenantId}
                      propertyId={tenant.propertyId}
                      tenantName={tenant.tenantName}
                      unitCount={activeUnitCount}
                    />
                  ) : null}
                </div>
              </div>
            </>
          ) : null}
          <div className="grid gap-2">
            <p className="text-xs font-semibold text-muted-foreground">{t("otherActions")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" render={<Link href={`/tenants/${tenant.id}/history`} />} nativeButton={false}>
                <History className="size-3.5" />
                {history("open")}
              </Button>
              {!isFormer ? (
                <Button variant="outline" render={<Link href={`/tenants/${tenant.id}/invoice`} />} nativeButton={false}>
                  <Printer className="size-3.5" />
                  {t("otherMonthBill")}
                </Button>
              ) : null}
              {!isFormer && previousMonthSettled ? (
                <Button variant="outline" render={<a href="#payment-history" />} nativeButton={false}>
                  <History className="size-3.5" />
                  {t("viewPreviousMonthPayment")}
                </Button>
              ) : null}
              {!isFormer ? (
                <Button variant="outline" render={<Link href={`/rent?tenant=${encodeURIComponent(tenant.id)}`} />} nativeButton={false}>
                  <Wallet className="size-3.5" />
                  {t("openRentCollection")}
                </Button>
              ) : null}
              {currentUser?.role === "ADMIN" ? (
                <MergeTenantDialog
                  tenantId={tenant.tenantId}
                  propertyId={tenant.propertyId}
                  tenantName={tenant.tenantName}
                  contactInfo={tenant.contactInfo}
                />
              ) : null}
            </div>
          </div>
        </div>
      </details>

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-base">{t("utilityBillsSection")}</CardTitle>
          {!isFormer ? (
            <TenantUtilityDefaultsDialog leaseId={tenant.id} defaults={tenant.utilityBillDefaults} />
          ) : null}
        </CardHeader>
        <CardContent>
          <MobileUtilityBillsList bills={tenant.utilityBills} returnTo={`/tenants/${tenant.id}`} allowPayment={isFormer} />
          <div className="hidden md:block">
            <UtilityBillsTable bills={tenant.utilityBills} returnTo={`/tenants/${tenant.id}`} allowPayment={isFormer} />
          </div>
        </CardContent>
      </Card>

      {hasDownpaymentHistory ? <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{t("downpaymentDetailsSection")}</CardTitle>
          {isFormer ? null : (
            <div className="flex flex-wrap justify-end gap-2">
              {tenant.currentDownpaymentBalance > 0 ? (
                <RecordTenantRentPaymentDialog deductFromAdvance
                  propertyId={tenant.propertyId} tenantLeaseId={tenant.id} tenantName={tenant.tenantName}
                  propertyName={tenant.propertyName} unitLabel={tenant.unitLabel}
                  monthlyRentAmount={tenant.monthlyRentAmount} currentDownpaymentBalance={tenant.currentDownpaymentBalance}
                  serviceChargeType={tenant.serviceChargeType} serviceChargeValue={tenant.serviceChargeValue}
                  rentRates={tenant.rentRates} paymentProgress={tenant.paymentProgress}
                  returnTo={`/tenants/${tenant.id}`} triggerLabel={t("deductFromAdvanceTitle")} leaseStartMonth={leaseStartMonth} />
              ) : null}
              <AdjustDepositDialog leaseId={tenant.id} balance={tenant.currentDownpaymentBalance} />
            </div>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">{t("initialDownpayment")}</p>
              <p className="font-mono font-semibold tabular-nums">
                {formatTaka(tenant.initialDownpaymentAmount)}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t("totalAdjusted")}</p>
              <p className="font-mono font-semibold tabular-nums text-warning">
                {formatTaka(tenant.totalAdjustedFromDownpayment)}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t("downpaymentBalance")}</p>
              <p className="font-mono font-semibold tabular-nums text-success">
                {formatTaka(tenant.currentDownpaymentBalance)}
              </p>
            </div>
          </div>

          <div className="border-t pt-3">
            <p className="mb-2 text-xs font-semibold text-muted-foreground">{t("adjustmentHistory")}</p>
            {tenant.downpaymentAdjustments.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">{t("noAdjustments")}</p>
            ) : (
              <>
              <div className="flex flex-col gap-1.5 md:hidden">
                {tenant.downpaymentAdjustments.map((a) => (
                  <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="text-xs">{monthLabel(a.month, locale)}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {formatDate(a.createdAt, locale)}
                        {a.reason ? ` · ${adjustmentReason(t, a.reason)}` : ""}
                      </p>
                    </div>
                    <span className="flex shrink-0 items-center gap-1 font-mono text-sm font-semibold tabular-nums text-warning">
                      {formatTaka(a.amountAdjusted)}
                      {canPutBack ? (
                        <ReversePaymentButton transactionId={a.id} kind="advance" compact detail={`${monthLabel(a.month, locale)}: ${formatTaka(a.amountAdjusted)}`} />
                      ) : null}
                    </span>
                  </div>
                ))}
              </div>
              <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("adjustedFor")}</TableHead>
                    <TableHead>{t("date")}</TableHead>
                    <TableHead className="text-right">{t("amount")}</TableHead>
                    <TableHead>{t("reason")}</TableHead>
                    {canPutBack ? <TableHead className="text-right">{t("actions")}</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tenant.downpaymentAdjustments.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>{monthLabel(a.month, locale)}</TableCell>
                      <TableCell className="font-mono text-muted-foreground">
                        {formatDate(a.createdAt, locale)}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-warning">
                        {formatTaka(a.amountAdjusted)}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{a.reason ? adjustmentReason(t, a.reason) : "—"}</TableCell>
                      {canPutBack ? (
                        <TableCell className="text-right">
                          <ReversePaymentButton transactionId={a.id} kind="advance" detail={`${monthLabel(a.month, locale)}: ${formatTaka(a.amountAdjusted)}`} />
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              </div>
              </>
            )}
          </div>
        </CardContent>
      </Card> : null}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("tenantInfo")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">{t("leaseStarted")}</span>
              <span className="font-mono font-medium tabular-nums">{formatDate(tenant.startDate, locale)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">{t("duration")}</span>
              <span className="font-mono font-medium tabular-nums">
                {tenant.durationMonths} {t("months")}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">{t("preferredPaymentMethod")}</span>
              <span className="text-right font-medium">{paymentMethodLabel(t, tenant.preferredMethod)}</span>
            </div>
            {tenant.avgPaymentDay != null ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">{t("avgPaymentDay")}</span>
                <span className="font-mono font-medium tabular-nums">{tenant.avgPaymentDay}</span>
              </div>
            ) : null}
            {isFormer && tenant.movedOutAt ? (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{t("vacatedOn")}</span>
                <span className="font-mono font-medium tabular-nums">{formatDate(tenant.movedOutAt, locale)}</span>
              </div>
            ) : null}
            {isFormer && tenant.leaseStatus === "VACATED" ? (
              <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">
                {tenant.currentDownpaymentBalance > 0 ? (
                  <SettleDepositDialog
                    leaseId={tenant.id}
                    propertyId={tenant.propertyId}
                    tenantName={tenant.tenantName}
                    currentDownpaymentBalance={tenant.currentDownpaymentBalance}
                    dues={tenant.overdueMonths}
                  />
                ) : null}
                {currentUser?.role === "ADMIN" ? (
                  <EditMoveOutDateDialog
                    leaseId={tenant.id}
                    propertyId={tenant.propertyId}
                    tenantName={tenant.tenantName}
                    startDate={tenant.startDate}
                    movedOutAt={tenant.movedOutAt}
                  />
                ) : null}
                <ReactivateLeaseButton leaseId={tenant.id} propertyId={tenant.propertyId} tenantName={tenant.tenantName} />
              </div>
            ) : null}
          </CardContent>
        </Card>

      {rentHistory.length > 0 ? (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("rentChangeHistory")}</CardTitle>
        </CardHeader>
        <CardContent>
            <ul className="divide-y">
              {[...rentHistory].reverse().map(({ effectiveMonth, monthlyRentAmount, previousRent }) => {
                const delta = previousRent == null ? 0 : monthlyRentAmount - previousRent;
                return (
                  <li key={effectiveMonth} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{monthLabel(effectiveMonth, locale)}</span>
                      {effectiveMonth > currentMonth ? <Badge variant="outline">{t("rentChangeScheduled")}</Badge> : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-sm tabular-nums">
                      {previousRent == null ? (
                        <span className="text-muted-foreground">{t("rentChangeFirstRate")}</span>
                      ) : (
                        <span className="text-muted-foreground">{formatTaka(previousRent)} →</span>
                      )}
                      <strong>{formatTaka(monthlyRentAmount)}</strong>
                      {delta !== 0 ? (
                        <Badge variant="secondary">
                          {t(delta > 0 ? "rentChangeIncrease" : "rentChangeDecrease", { amount: formatTaka(Math.abs(delta)) })}
                        </Badge>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
        </CardContent>
      </Card>
      ) : null}

      {tenant.tenantDocuments.length > 0 || tenant.leaseDocuments.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("tenantDocuments")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {tenant.tenantDocuments.map((d, i) => (
              <a
                key={d.id}
                href={d.fileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 rounded-lg border bg-muted/40 px-3 py-1.5 text-sm text-primary hover:underline"
              >
                <FileText className="size-3.5" />
                {d.label === "NID_CARD"
                  ? t("nidPhoto")
                  : d.label === "TENANT_PHOTO"
                    ? t("tenantPhoto")
                    : // Legacy documents uploaded before the label field existed —
                      // fall back to a positional name rather than guessing.
                      `${t("tenantDocuments")} ${i + 1}`}
              </a>
            ))}
            {tenant.leaseDocuments.map((d) => (
              <a
                key={d.id}
                href={d.fileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 rounded-lg border bg-muted/40 px-3 py-1.5 text-sm text-primary hover:underline"
              >
                <FileText className="size-3.5" />
                {t("agreementCopyLabel")}
              </a>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
