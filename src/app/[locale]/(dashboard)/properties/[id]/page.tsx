import { notFound } from "next/navigation";
import { createElement } from "react";
import { getTranslations, getLocale } from "next-intl/server";
import {
  ArrowLeft,
  Building2,
  MapPin,
  User,
  FileText,
  TrendingUp,
  TrendingDown,
  Wallet,
  Receipt,
  Pencil,
  Users2,
  HardHat,
  Banknote,
  AlertTriangle,
  DoorOpen,
  UserX,
  Zap,
  BedDouble,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatTile } from "@/components/stat-tile";
import { TenantsTable } from "@/components/properties/tenants-table";
import { StaffTable } from "@/components/properties/staff-table";
import { GuestStaysTable } from "@/components/properties/guest-stays-table";
import { MobileTenantsList } from "@/components/mobile/mobile-tenants-list";
import { MobileStaffList } from "@/components/mobile/mobile-staff-list";
import { MobileGuestStaysList } from "@/components/mobile/mobile-guest-stays-list";
import { MobileUtilityBillsList } from "@/components/mobile/mobile-utility-bills-list";
import { AddGuestStayDialogGlobal } from "@/components/properties/add-guest-stay-dialog-global";
import { formatTaka, formatDate } from "@/lib/format";
import { paymentMethodLabel } from "@/lib/payment-method";
import { cn } from "@/lib/utils";
import { getPropertyDetail, getAllTenants } from "@/lib/properties-data";
import { isHotelType } from "@/lib/property-types";
import { DeletePropertyButton } from "@/components/properties/delete-property-button";
import { AddUnitTypeDialog } from "@/components/properties/add-unit-type-dialog";
import { AddUnitDialog } from "@/components/properties/add-unit-dialog";
import { EditUnitTypeDialog } from "@/components/properties/edit-unit-type-dialog";
import { UnitDetailDialog } from "@/components/properties/unit-detail-dialog";
import { AddExpenseDialog } from "@/components/properties/add-expense-dialog";
import { AddUtilityBillDialog } from "@/components/properties/add-utility-bill-dialog";
import { UtilityBillsTable } from "@/components/properties/utility-bills-table";
import { RecordOwnerRentPaymentDialog } from "@/components/properties/record-owner-rent-payment-dialog";
import { EndLeaseAgreementButton } from "@/components/properties/end-lease-agreement-button";
import { RenewLeaseAgreementDialog } from "@/components/properties/renew-lease-agreement-dialog";
import { getTypeIcon } from "@/lib/property-types";
import { PropertyTabs } from "@/components/properties/property-tabs";
import { AddTenantDialogGlobal } from "@/components/properties/add-tenant-dialog-global";
import { AddEmployeeDialogGlobal } from "@/components/properties/add-employee-dialog-global";
import { RememberVisit } from "@/lib/recent-pages";
import { getRentPaidThrough, getRentTakenThisMonth } from "@/lib/rent-paid-through-data";

const EXPENSE_TYPE_LABEL_KEYS: Record<string, string> = {
  UTILITY_EXPENSE: "expenseTypeUtility",
  MAINTENANCE_EXPENSE: "expenseTypeMaintenance",
  OTHER: "expenseTypeOther",
};

export default async function PropertyDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const locale = await getLocale();
  const { id } = await params;
  const { tab } = await searchParams;
  const [t, property, allTenants] = await Promise.all([
    getTranslations("Properties"),
    getPropertyDetail(id),
    getAllTenants(),
  ]);

  if (!property) notFound();
  const leaseIds = property.tenants.map((tenant) => tenant.id);
  const [paidThrough, rentTakenThisMonth] = await Promise.all([getRentPaidThrough(leaseIds), getRentTakenThisMonth(leaseIds)]);

  const vacantUnits = property.totalUnits - property.occupiedUnits;
  const isFixedRent = property.activeAgreement?.fixedMonthlyRentAmount != null;
  const typeIcon = getTypeIcon(t, property.type);
  const profitable = property.netProfit >= 0;
  // Takes guests: a hotel, or a property given a nightly rate.
  const isHotel = isHotelType(property.type) || property.allUnits.some((unit) => unit.tenantDefaultNightlyRateAmount != null);
  const bookableRooms = property.allUnits.filter((unit) => unit.bookable);
  // Current tenants only: people who moved out are counted on their own tab of the tenants table.
  const activeTenantCount = property.tenants.filter((tenant) => tenant.leaseStatus === "ACTIVE").length;
  const addTenantUnits = property.vacantUnitsList.map((unit) => ({
    id: unit.id,
    label: unit.label,
    unitTypeLabel: unit.unitTypeLabel,
    tenantDefaultRentAmount: unit.tenantDefaultRentAmount ?? null,
    tenantDefaultDownpaymentAmount: unit.tenantDefaultDownpaymentAmount ?? null,
  }));

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6">
      <RememberVisit kind="property" href={`/properties/${property.id}`} label={property.name} />
      <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <Link href="/properties" className="hover:text-foreground hover:underline">
          {t("title")}
        </Link>
        <span>/</span>
        <span className="truncate text-foreground">{property.name}</span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon-sm" render={<Link href="/properties" />} nativeButton={false}>
            <ArrowLeft className="size-4" />
          </Button>
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
            {createElement(typeIcon, { className: "size-5" })}
          </span>
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              {property.displayId} · {property.type ?? t("title")}
            </p>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight">{property.name}</h1>
              <Badge
                className={cn(
                  "border-transparent",
                  property.status === "ACTIVE"
                    ? "bg-success/15 text-success"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {property.status === "ACTIVE" ? t("active") : t("inactive")}
              </Badge>
            </div>
            {property.address ? (
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <MapPin className="size-3.5" />
                {property.address}
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" render={<Link href={`/properties/${property.id}/edit`} />} nativeButton={false}>
            <Pencil className="size-3.5" />
            {t("edit")}
          </Button>
          <DeletePropertyButton propertyId={property.id} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4 2xl:grid-cols-7">
        <StatTile
          label={t("expectedIncome")}
          value={formatTaka(property.expectedIncome)}
          icon={TrendingUp}
          tone="default"
          hint={t("receivedThisMonth", { amount: formatTaka(property.collectedIncome) })}
        />
        <StatTile
          label={t("leaseCost")}
          value={formatTaka(property.monthlyOwnerRent)}
          icon={Wallet}
          tone="violet"
          hint={property.ownerRentUnpaid > 0 ? `${t("paidToOwner")} · ${t("ownerRentNotPaidYet", { amount: formatTaka(property.ownerRentUnpaid) })}` : t("paidToOwner")}
        />
        <StatTile
          label={t("otherExpenseThisMonth")}
          value={formatTaka(property.totalExpense)}
          icon={Receipt}
          tone="warning"
          hint={`${property.expenses.length} ${t("entries")}`}
        />
        <StatTile
          label={t("netProfit")}
          value={formatTaka(property.netProfit)}
          icon={profitable ? TrendingUp : TrendingDown}
          tone={profitable ? "success" : "destructive"}
          hint={`${property.profitMargin}% ${t("margin")}`}
        />
        <StatTile
          label={t("overdueRent")}
          value={formatTaka(property.totalPastDueRent)}
          icon={AlertTriangle}
          tone={property.totalPastDueRent > 0 ? "destructive" : "default"}
        />
        <StatTile
          label={t("vacantUnitsCount")}
          value={String(vacantUnits)}
          icon={DoorOpen}
          tone={vacantUnits > 0 ? "warning" : "teal"}
        />
        <StatTile
          label={t("overduePayroll")}
          value={formatTaka(property.totalPastDuePayroll)}
          icon={UserX}
          tone={property.totalPastDuePayroll > 0 ? "destructive" : "default"}
        />
      </div>

      <PropertyTabs
        initialTab={tab}
        tabs={[
          {
            value: "units",
            label: t("propertyTabUnits"),
            count: property.totalUnits,
            content: (
              <>
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <span className="flex size-7 items-center justify-center rounded-lg bg-warning/12 text-warning">
                        <DoorOpen className="size-3.5" />
                      </span>
                      {t("vacantUnitsListTitle")} ({property.vacantUnitsList.length})
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {property.vacantUnitsList.length === 0 ? (
                      <p className="py-8 text-center text-sm text-muted-foreground">{t("noVacantUnits")}</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {property.vacantUnitsList.map((u) => (
                          <UnitDetailDialog
                            key={u.id}
                            unit={u}
                            propertyId={property.id}
                            propertyType={property.type}
                            tenants={allTenants}
                            triggerClassName="rounded-md border border-warning/30 bg-warning/10 px-2 py-1 text-xs font-medium text-warning hover:bg-warning/20"
                          >
                            {u.label}
                            <span className="ml-1 text-warning/70">· {u.unitTypeLabel}</span>
                          </UnitDetailDialog>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex-row items-center justify-between space-y-0">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
                        <Building2 className="size-3.5" />
                      </span>
                      {t("unitTypes")}
                    </CardTitle>
                    <AddUnitTypeDialog
                      propertyId={property.id}
                      propertyType={property.type}
                      existingUnitCount={property.totalUnits}
                    />
                  </CardHeader>
                  <CardContent>
                    <p className="mb-2 text-sm text-muted-foreground">{t("unitListHint")}</p>
                    <p className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                      <span className="flex items-center gap-1.5"><span className="size-3 rounded-sm border border-success/40 bg-success/25" />{t("unitLegendRented")}</span>
                      <span className="flex items-center gap-1.5"><span className="size-3 rounded-sm border border-warning/40 bg-warning/25" />{t("unitLegendVacant")}</span>
                      <span className="flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-primary" />{t("unitLegendCustom")}</span>
                    </p>
                    {property.unitTypes.length === 0 ? (
                      <p className="py-8 text-center text-sm text-muted-foreground">{t("noUnitTypes")}</p>
                    ) : (
                      <div className="flex flex-col gap-4">
                        {property.unitTypes.map((ut) => (
                          <div key={ut.id} className="rounded-lg border p-3">
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-medium">{ut.label}</p>
                                <p className="text-xs text-muted-foreground">
                                  {ut.sizeValue ? `${ut.sizeValue} ${ut.sizeUnit} · ` : ""}
                                  {isFixedRent
                                    ? t("fixedTotalRent")
                                    : ut.ownerRentAmount != null
                                      ? `${formatTaka(ut.ownerRentAmount)} ${t("monthlyOwnerRent").toLowerCase()}`
                                      : t("ownerRentNotSetYet")}
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <AddUnitDialog propertyId={property.id} unitTypeId={ut.id} unitTypeLabel={ut.label} />
                                <EditUnitTypeDialog
                                  propertyId={property.id}
                                  propertyType={property.type}
                                  unitType={ut}
                                  totalUnitCount={property.totalUnits}
                                />
                              </div>
                            </div>
                            {(() => {
                              const unitChip = (u: (typeof ut.units)[number]) => {
                                const isCustomRent =
                                  u.sizeValue !== ut.sizeValue ||
                                  u.sizeUnit !== ut.sizeUnit ||
                                  u.ownerRentAmount !== ut.ownerRentAmount ||
                                  u.ownerDownpaymentAmount !== ut.ownerDownpaymentAmount ||
                                  u.tenantDefaultRentAmount !== ut.tenantDefaultRentAmount ||
                                  u.tenantDefaultDownpaymentAmount !== ut.tenantDefaultDownpaymentAmount ||
                                  u.tenantDefaultNightlyRateAmount !== ut.tenantDefaultNightlyRateAmount;
                                const titleParts = [
                                  u.tenantName,
                                  u.sizeValue != null ? `${u.sizeValue} ${u.sizeUnit ?? ""}`.trim() : null,
                                  u.ownerRentAmount != null
                                    ? `${t("ownerRentAmount")}: ${formatTaka(u.ownerRentAmount)}`
                                    : null,
                                  u.ownerDownpaymentAmount != null
                                    ? `${t("ownerDownpaymentAmount")}: ${formatTaka(u.ownerDownpaymentAmount)}`
                                    : null,
                                  u.tenantDefaultRentAmount != null
                                    ? `${t("tenantDefaultRentAmount")}: ${formatTaka(u.tenantDefaultRentAmount)}`
                                    : null,
                                  u.tenantDefaultDownpaymentAmount != null
                                    ? `${t("tenantDefaultDownpaymentAmount")}: ${formatTaka(u.tenantDefaultDownpaymentAmount)}`
                                    : null,
                                  u.tenantDefaultNightlyRateAmount != null
                                    ? `${t("tenantDefaultNightlyRateAmount")}: ${formatTaka(u.tenantDefaultNightlyRateAmount)}`
                                    : null,
                                ].filter(Boolean);
                                return (
                                  <UnitDetailDialog
                                    key={u.id}
                                    unit={u}
                                    propertyId={property.id}
                                    propertyType={property.type}
                                    tenants={allTenants}
                                    triggerClassName={cn(
                                      "relative inline-flex min-h-9 min-w-9 items-center justify-center rounded-md border px-2.5 text-sm font-medium",
                                      u.status === "INACTIVE"
                                        ? "border-muted-foreground/20 bg-muted text-muted-foreground opacity-60 hover:opacity-80"
                                        : u.occupied
                                          ? "border-success/30 bg-success/10 text-success hover:bg-success/20"
                                          : "border-warning/30 bg-warning/10 text-warning hover:bg-warning/20"
                                    )}
                                  >
                                    <span
                                      title={titleParts.length > 0 ? titleParts.join(" · ") : undefined}
                                      className={u.status === "INACTIVE" ? "line-through" : undefined}
                                    >
                                      {u.label}
                                    </span>
                                    {isCustomRent ? (
                                      <span className="absolute -top-1 -right-1 size-1.5 rounded-full bg-primary" />
                                    ) : null}
                                  </UnitDetailDialog>
                                );
                              };
                              // Switched-off units (out of use, or split up) stay out of the way until asked for.
                              const off = ut.units.filter((u) => u.status === "INACTIVE");
                              return (
                                <>
                                  <div className="flex flex-wrap gap-1.5">{ut.units.filter((u) => u.status !== "INACTIVE").map(unitChip)}</div>
                                  {off.length ? (
                                    <details className="mt-2">
                                      <summary className="cursor-pointer text-xs text-muted-foreground">{t("closedUnits", { count: off.length })}</summary>
                                      <div className="mt-2 flex flex-wrap gap-1.5">{off.map(unitChip)}</div>
                                    </details>
                                  ) : null}
                                </>
                              );
                            })()}
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </>
            ),
          },
          {
            value: "tenants",
            label: t("propertyTabTenants"),
            count: activeTenantCount,
            content: (
              <>
                <Card>
                  <CardHeader className="flex-row items-center justify-between space-y-0">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
                        <Users2 className="size-3.5" />
                      </span>
                                {t("tenants")} ({activeTenantCount})
                    </CardTitle>
                    {addTenantUnits.length ? (
                      <AddTenantDialogGlobal
                        properties={[{ id: property.id, name: property.name, units: addTenantUnits }]}
                        existingTenants={allTenants}
                        initialPropertyId={property.id}
                        returnTo={`/properties/${property.id}`}
                      />
                    ) : null}
                  </CardHeader>
                  <CardContent>
                    <MobileTenantsList tenants={property.tenants} />
                    <div className="hidden md:block">
                      <TenantsTable tenants={property.tenants} paidThrough={paidThrough} rentTakenThisMonth={rentTakenThisMonth} />
                    </div>
                  </CardContent>
                </Card>
                {/* Guest bookings belong to hotels; any other property shows them only if it already has some. */}
                {isHotel || property.guestStays.length ? (
                  <Card>
                    <CardHeader className="flex-row items-center justify-between space-y-0">
                      <CardTitle className="flex items-center gap-2 text-base">
                        <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
                          <BedDouble className="size-3.5" />
                        </span>
                        {t("guestStaysPageTitle")} ({property.guestStays.length})
                      </CardTitle>
                      {isHotel && bookableRooms.length ? (
                        <AddGuestStayDialogGlobal
                          properties={[{ id: property.id, name: property.name, units: bookableRooms }]}
                          initialPropertyId={property.id}
                          returnTo={`/properties/${property.id}`}
                        />
                      ) : null}
                    </CardHeader>
                    <CardContent>
                      <MobileGuestStaysList bookings={property.guestStays} />
                      <div className="hidden md:block">
                        <GuestStaysTable bookings={property.guestStays} />
                      </div>
                    </CardContent>
                  </Card>
                ) : null}
              </>
            ),
          },
          {
            value: "staff",
            label: t("propertyTabStaff"),
            count: property.staff.length,
            content: (
              <Card>
                <CardHeader className="flex-row items-center justify-between space-y-0">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
                      <HardHat className="size-3.5" />
                    </span>
                    {t("staff")} ({property.staff.length})
                  </CardTitle>
                  <AddEmployeeDialogGlobal properties={[{ id: property.id, name: property.name }]} returnTo={`/properties/${property.id}`} />
                </CardHeader>
                <CardContent>
                  <MobileStaffList staff={property.staff} propertyId={property.id} />
                  <div className="hidden md:block">
                    <StaffTable staff={property.staff} payrollCost={property.payrollCost} propertyId={property.id} />
                  </div>
                </CardContent>
              </Card>
            ),
          },
          {
            value: "costs",
            label: t("propertyTabCosts"),
            content: (
              <>
                <Card>
                  <CardHeader className="flex-row items-center justify-between space-y-0">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <span className="flex size-7 items-center justify-center rounded-lg bg-destructive/12 text-destructive">
                        <Banknote className="size-3.5" />
                      </span>
                      {t("expenses")}
                    </CardTitle>
                    <AddExpenseDialog propertyId={property.id} units={property.allUnits} />
                  </CardHeader>
                  <CardContent>
                    {property.expenses.length === 0 ? (
                      <p className="py-8 text-center text-sm text-muted-foreground">{t("noExpenses")}</p>
                    ) : (
                      <>
                      <div className="flex flex-col gap-3 md:hidden">
                        <Card className="overflow-hidden p-0">
                          <ul className="divide-y">
                            {property.expenses.map((e) => (
                              <li key={e.id} className="flex items-center gap-3 px-4 py-3">
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-medium">
                                    {t(EXPENSE_TYPE_LABEL_KEYS[e.type] ?? "expenseTypeOther")}
                                  </p>
                                  <p className="truncate text-xs text-muted-foreground">
                                    {formatDate(e.date, locale)}
                                    {e.unitLabel ? ` · ${e.unitLabel}` : ""}
                                    {e.notes ? ` · ${e.notes}` : ""}
                                  </p>
                                </div>
                                <span className="shrink-0 font-mono text-sm font-semibold tabular-nums">
                                  {formatTaka(e.amount)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </Card>
                        <div className="flex items-center justify-between px-1 text-sm">
                          <span className="text-muted-foreground">{t("total")}</span>
                          <span className="font-mono font-semibold tabular-nums">{formatTaka(property.totalExpense)}</span>
                        </div>
                      </div>
                      <div className="hidden md:block">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{t("date")}</TableHead>
                            <TableHead>{t("category")}</TableHead>
                            <TableHead>{t("unit")}</TableHead>
                            <TableHead>{t("note")}</TableHead>
                            <TableHead>{t("paymentMethod")}</TableHead>
                            <TableHead className="text-right">{t("amount")}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {property.expenses.map((e) => (
                            <TableRow key={e.id}>
                              <TableCell className="font-mono text-muted-foreground">{formatDate(e.date, locale)}</TableCell>
                              <TableCell>{t(EXPENSE_TYPE_LABEL_KEYS[e.type] ?? "expenseTypeOther")}</TableCell>
                              <TableCell className="font-mono text-muted-foreground">{e.unitLabel ?? "—"}</TableCell>
                              <TableCell className="text-muted-foreground">{e.notes ?? "—"}</TableCell>
                              <TableCell className="text-muted-foreground">
                                {paymentMethodLabel(t, e.paymentMethod)}
                              </TableCell>
                              <TableCell className="text-right font-mono tabular-nums">
                                {formatTaka(e.amount)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                        <TableFooter>
                          <TableRow>
                            <TableCell colSpan={5} className="text-right text-muted-foreground">
                              {t("total")}
                            </TableCell>
                            <TableCell className="text-right font-mono font-semibold tabular-nums">
                              {formatTaka(property.totalExpense)}
                            </TableCell>
                          </TableRow>
                        </TableFooter>
                      </Table>
                      </div>
                      </>
                    )}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex-row items-center justify-between space-y-0">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
                        <Zap className="size-3.5" />
                      </span>
                      {t("utilityBillsSection")}
                    </CardTitle>
                    <AddUtilityBillDialog
                      propertyId={property.id}
                      units={property.allUnits}
                    />
                  </CardHeader>
                  <CardContent>
                    <MobileUtilityBillsList
                      bills={property.utilityBills}
                      returnTo={`/properties/${property.id}`}
                    />
                    <div className="hidden md:block">
                      <UtilityBillsTable bills={property.utilityBills} />
                    </div>
                  </CardContent>
                </Card>
              </>
            ),
          },
          {
            value: "owner",
            label: t("propertyTabOwner"),
            content: (
              <div className="grid gap-4 lg:grid-cols-3">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
                        <User className="size-3.5" />
                      </span>
                      {t("ownerInfo")}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-1 text-sm">
                    <p className="font-medium">{property.owner.name}</p>
                    {property.owner.contactInfo ? (
                      <p className="text-muted-foreground">{property.owner.contactInfo}</p>
                    ) : null}
                    {property.owner.address ? (
                      <p className="text-muted-foreground">{property.owner.address}</p>
                    ) : null}

                    <div className="mt-3! space-y-1.5 border-t pt-3">
                      {property.activeAgreement ? (
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground">{t("leaseSince")}</span>
                          <span className="font-medium tabular-nums">
                            {formatDate(property.activeAgreement.startDate, locale)}
                          </span>
                        </div>
                      ) : null}
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">{t("leaseCost")}</span>
                        <span className="font-mono font-medium tabular-nums">
                          {formatTaka(property.monthlyOwnerRent)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">{t("totalUnitsLabel")}</span>
                        <span className="font-mono font-medium tabular-nums">{property.totalUnits}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">{t("occupancy")}</span>
                        <span className="font-mono font-medium tabular-nums text-success">
                          {property.totalUnits > 0
                            ? Math.round((property.occupiedUnits / property.totalUnits) * 100)
                            : 0}
                          %
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card className="lg:col-span-2">
                  <CardHeader className="flex-row items-center justify-between space-y-0">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <span className="flex size-7 items-center justify-center rounded-lg bg-warning/12 text-warning">
                        <FileText className="size-3.5" />
                      </span>
                      {t("activeLeaseAgreement")}
                    </CardTitle>
                    <div className="flex flex-wrap items-center gap-2">
                      {property.activeAgreement ? (
                        <>
                          <RecordOwnerRentPaymentDialog
                            propertyId={property.id}
                            ownerLeaseAgreementId={property.activeAgreement.id}
                            defaultAmount={property.ownerRentUnpaid}
                            units={property.allUnits}
                          />
                          <EndLeaseAgreementButton
                            agreementId={property.activeAgreement.id}
                            propertyId={property.id}
                            downpaymentAmount={property.activeAgreement.downpaymentAmount}
                          />
                        </>
                      ) : null}
                      <RenewLeaseAgreementDialog
                        propertyId={property.id}
                        oldAgreementId={property.activeAgreement?.id}
                        currentFixedMonthlyRentAmount={property.activeAgreement?.fixedMonthlyRentAmount}
                      />
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    {property.activeAgreement ? (
                      <>
                        <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
                          <p>
                            <span className="text-muted-foreground">{t("downpaymentAmount")}: </span>
                            <span className="font-semibold tabular-nums">
                              {formatTaka(property.totalOwnerDownpayment)}
                            </span>
                          </p>
                          {isFixedRent ? (
                            <p>
                              <span className="text-muted-foreground">{t("fixedMonthlyRentAmount")}: </span>
                              <span className="font-semibold tabular-nums">
                                {formatTaka(property.activeAgreement.fixedMonthlyRentAmount!)}
                              </span>
                            </p>
                          ) : null}
                        </div>
                        <p className="text-muted-foreground">
                          {formatDate(property.activeAgreement.startDate, locale)}
                          {property.activeAgreement.endDate
                            ? ` – ${formatDate(property.activeAgreement.endDate, locale)}`
                            : ""}
                        </p>
                        {property.activeAgreement.notes ? (
                          <p className="text-muted-foreground">{property.activeAgreement.notes}</p>
                        ) : null}

                        {property.activeAgreement.documents.length > 0 ? (
                          <div className="flex flex-col gap-1.5 border-t pt-3">
                            {property.activeAgreement.documents.map((d) => (
                              <a
                                key={d.id}
                                href={d.fileUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-primary underline-offset-2 hover:underline"
                              >
                                <FileText className="size-4 shrink-0 text-muted-foreground" />
                                {t("viewDocument")}
                                <span className="ml-auto text-xs font-normal text-muted-foreground">
                                  {formatDate(d.uploadedAt, locale)}
                                </span>
                              </a>
                            ))}
                          </div>
                        ) : (
                          <p className="border-t pt-3 text-xs text-muted-foreground">{t("noDocuments")}</p>
                        )}

                        <div className="border-t pt-3">
                          <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                            {t("rentPaymentHistory")}
                          </p>
                          {property.activeAgreement.rentPayments.length === 0 ? (
                            <p className="text-xs text-muted-foreground">{t("noRentPayments")}</p>
                          ) : (
                            <div className="flex flex-col gap-1">
                              {property.activeAgreement.rentPayments.map((p) => (
                                <div
                                  key={p.id}
                                  className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2.5 py-1.5 text-xs"
                                >
                                  <span className="font-mono text-muted-foreground">{formatDate(p.dueDate, locale)}</span>
                                  <span className="text-muted-foreground">{p.unitLabel ?? t("wholeProperty")}</span>
                                  <span className="text-muted-foreground">{paymentMethodLabel(t, p.paymentMethod)}</span>
                                  <span className="font-mono font-medium tabular-nums">{formatTaka(p.paidAmount)}</span>
                                  <Badge className="border-transparent bg-success/15 text-success">{t("paid")}</Badge>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </>
                    ) : (
                      <p className="py-4 text-center text-muted-foreground">
                        {t("noActiveLeaseAgreement")}
                      </p>
                    )}
                  </CardContent>
                </Card>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
