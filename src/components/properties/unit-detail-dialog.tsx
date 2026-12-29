"use client";

import { useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { toast } from "sonner";
import { Loader2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatTaka, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { isHotelType } from "@/lib/property-types";
import { updateUnitStatus } from "@/lib/actions/units";
import { AddTenantForm } from "@/components/properties/add-tenant-form";
import { VacateTenantDialog } from "@/components/properties/vacate-tenant-dialog";
import { ShiftTenantDialog } from "@/components/properties/shift-tenant-dialog";
import { isCombinedUnitLabel } from "@/lib/unit-label-key";
import { SplitUnitDialog } from "@/components/properties/split-unit-dialog";
import type { PropertyDetail } from "@/lib/properties-data";
import { ConfirmAction } from "@/components/confirm-action";
import { useSafeSubmit } from "@/hooks/use-safe-submit";

type UnitShape = PropertyDetail["unitTypes"][number]["units"][number] & {
  unitTypeLabel?: string;
};

export function UnitDetailDialog({
  unit,
  propertyId,
  propertyType,
  tenants,
  triggerClassName,
  children,
}: {
  unit: UnitShape;
  propertyId: string;
  propertyType?: string | null;
  tenants: { id: string; name: string; contactInfo: string | null }[];
  triggerClassName?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [showAddTenant, setShowAddTenant] = useState(false);
  const { isPending, run } = useSafeSubmit(t("unitStatusUpdatedToast"));

  function switchUnit(status: "ACTIVE" | "INACTIVE") {
    const formData = new FormData();
    formData.set("unitId", unit.id);
    formData.set("propertyId", propertyId);
    formData.set("status", status);
    // An answer back means it was refused: a guest has a booking in this room.
    run(() => updateUnitStatus(formData), (result) => { if (result) toast.error(t("roomHasBooking", { guest: result.guest })); });
  }
  const [mountedAt] = useState(Date.now);
  const isHotel = isHotelType(propertyType);

  const vacantDays = unit.vacantSince
    ? Math.max(0, Math.floor((mountedAt - new Date(unit.vacantSince).getTime()) / 86_400_000))
    : null;

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setShowAddTenant(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <span
        role="button"
        tabIndex={0}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={cn("cursor-pointer", triggerClassName)}
      >
        {children}
      </span>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            {unit.label}
            {unit.unitTypeLabel ? (
              <span className="text-sm font-normal text-muted-foreground">
                · {unit.unitTypeLabel}
              </span>
            ) : null}
            <Badge
              className={cn(
                "ml-auto border-transparent",
                unit.status !== "ACTIVE" ? "bg-muted text-muted-foreground"
                  : unit.occupied ? "bg-success/15 text-success" : "bg-warning/15 text-warning"
              )}
            >
              {unit.status !== "ACTIVE" ? t("unitStatusInactive") : unit.occupied ? t("unitLegendRented") : t("unitLegendVacant")}
            </Badge>
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-4 text-sm">
          {/* No figures recorded for this unit: no empty box. */}
          {unit.sizeValue != null || unit.ownerRentAmount != null || unit.ownerDownpaymentAmount != null
            || unit.tenantDefaultRentAmount != null || (isHotel && unit.tenantDefaultNightlyRateAmount != null) ? (
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 rounded-lg border bg-muted/40 p-4">
              {unit.sizeValue != null ? (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t("sizeValue")}</span>
                  <span className="font-mono font-medium tabular-nums">
                    {unit.sizeValue} {unit.sizeUnit ?? ""}
                  </span>
                </div>
              ) : null}
              {unit.ownerRentAmount != null ? (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t("ownerRentAmount")}</span>
                  <span className="font-mono font-medium tabular-nums">
                    {formatTaka(unit.ownerRentAmount)}
                  </span>
                </div>
              ) : null}
              {unit.ownerDownpaymentAmount != null ? (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t("ownerDownpaymentAmount")}</span>
                  <span className="font-mono font-medium tabular-nums">
                    {formatTaka(unit.ownerDownpaymentAmount)}
                  </span>
                </div>
              ) : null}
              {unit.tenantDefaultRentAmount != null ? (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t("tenantDefaultRentAmount")}</span>
                  <span className="font-mono font-medium tabular-nums">
                    {formatTaka(unit.tenantDefaultRentAmount)}
                  </span>
                </div>
              ) : null}
              {isHotel && unit.tenantDefaultNightlyRateAmount != null ? (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t("tenantDefaultNightlyRateAmount")}</span>
                  <span className="font-mono font-medium tabular-nums">
                    {formatTaka(unit.tenantDefaultNightlyRateAmount)}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}

          {unit.occupied && unit.currentTenant ? (
            <div className="rounded-lg border border-success/30 bg-success/5 p-4">
              <p className="mb-2 text-xs font-semibold text-success">{t("currentTenant")}</p>
              <p className="text-base font-medium">{unit.currentTenant.name}</p>
              <div className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t("monthlyRent")}</span>
                  <span className="font-mono font-medium tabular-nums">
                    {formatTaka(unit.currentTenant.monthlyRentAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t("initialDownpayment")}</span>
                  <span className="font-mono font-medium tabular-nums">
                    {formatTaka(unit.currentTenant.downpaymentAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t("downpaymentBalance")}</span>
                  <span
                    className={cn(
                      "font-mono font-medium tabular-nums",
                      unit.currentTenant.currentDownpaymentBalance < unit.currentTenant.downpaymentAmount
                        ? "text-warning"
                        : undefined
                    )}
                  >
                    {formatTaka(unit.currentTenant.currentDownpaymentBalance)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t("overdueRent")}</span>
                  <span
                    className={cn(
                      "font-mono font-medium tabular-nums",
                      unit.currentTenant.pastDueAmount > 0 ? "text-destructive" : undefined
                    )}
                  >
                    {formatTaka(unit.currentTenant.pastDueAmount)}
                    {unit.currentTenant.pastDueMonthsCount > 1
                      ? ` · ${t("monthsOverdueCount", { count: unit.currentTenant.pastDueMonthsCount })}`
                      : ""}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t("leaseStarted")}</span>
                  <span className="font-mono font-medium tabular-nums">
                    {formatDate(unit.currentTenant.startDate, locale)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t("leaseEnds")}</span>
                  <span className="font-mono font-medium tabular-nums">
                    {unit.currentTenant.endDate ? formatDate(unit.currentTenant.endDate, locale) : t("noEndDateSet")}
                  </span>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <ShiftTenantDialog
                  leaseId={unit.currentTenant.leaseId}
                  propertyId={propertyId}
                  tenantName={unit.currentTenant.name}
                  currentDownpaymentBalance={unit.currentTenant.currentDownpaymentBalance}
                  dues={unit.currentTenant.overdueMonths}
                  startDate={unit.currentTenant.startDate}
                />
                <VacateTenantDialog
                  leaseId={unit.currentTenant.leaseId}
                  propertyId={propertyId}
                  tenantName={unit.currentTenant.name}
                  unitLabel={unit.label}
                  currentDownpaymentBalance={unit.currentTenant.currentDownpaymentBalance}
                  dues={unit.currentTenant.overdueMonths}
                  startDate={unit.currentTenant.startDate}
                />
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-warning/30 bg-warning/5 p-4">
              <p className="mb-2 text-xs font-semibold text-warning">
                {vacantDays != null ? t("vacantDays", { count: vacantDays }) : t("vacantSinceUnknown")}
              </p>
              {unit.lastTenant ? (
                <>
                  <p className="mb-1 text-xs font-medium text-muted-foreground">{t("lastTenant")}</p>
                  <p className="text-base font-medium">{unit.lastTenant.name}</p>
                  <div className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">{t("monthlyRent")}</span>
                      <span className="font-mono font-medium tabular-nums">
                        {formatTaka(unit.lastTenant.monthlyRentAmount)}
                      </span>
                    </div>
                    {unit.lastTenant.leftOn ? (
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">{t("vacantSince")}</span>
                        <span className="font-mono font-medium tabular-nums">
                          {formatDate(unit.lastTenant.leftOn, locale)}
                        </span>
                      </div>
                    ) : null}
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{t("noPreviousTenant")}</p>
              )}
            </div>
          )}

          {/* A switched-off unit (out of service or split) is switched on before it is let again. */}
          {!unit.occupied && unit.status === "ACTIVE" ? (
            <>
              {!showAddTenant ? (
                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  onClick={() => setShowAddTenant(true)}
                >
                  <UserPlus className="size-3.5" />
                  {t("addTenant")}
                </Button>
              ) : (
                <AddTenantForm
                  fixedUnit
                  properties={[{
                    id: propertyId,
                    name: "",
                    units: [{
                      id: unit.id,
                      label: unit.label,
                      unitTypeLabel: unit.unitTypeLabel ?? "",
                      tenantDefaultRentAmount: unit.tenantDefaultRentAmount ?? null,
                      tenantDefaultDownpaymentAmount: unit.tenantDefaultDownpaymentAmount ?? null,
                    }],
                  }]}
                  existingTenants={tenants}
                  onCancel={() => setShowAddTenant(false)}
                />
              )}
            </>
          ) : null}
        </div>

        <DialogFooter className="items-center">
          {unit.currentTenant && unit.status === "ACTIVE" ? null : <span className="me-auto text-xs text-muted-foreground">{t("unitOtherActions")}</span>}
          {!unit.currentTenant && unit.status === "ACTIVE" && isCombinedUnitLabel(unit.label) ? (
            <SplitUnitDialog unitId={unit.id} propertyId={propertyId} unitLabel={unit.label} />
          ) : null}
          {unit.currentTenant && unit.status === "ACTIVE" ? null : (
            unit.status === "ACTIVE" ? (
              <ConfirmAction
                trigger={<Button type="button" variant="outline" size="sm" disabled={isPending} className="text-destructive hover:text-destructive" />}
                title={t("confirmDeactivateUnitTitle", { unit: unit.label })}
                description={t("confirmDeactivateUnitDesc")}
                confirmLabel={t("deactivateUnit")}
                pending={isPending}
                onConfirm={() => switchUnit("INACTIVE")}
              >
                {t("deactivateUnit")}
              </ConfirmAction>
            ) : (
              <Button type="button" variant="outline" size="sm" disabled={isPending} onClick={() => switchUnit("ACTIVE")}>
                {isPending ? <Loader2 className="size-3.5 animate-spin" /> : null}
                {t("activateUnit")}
              </Button>
            )
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
