"use client";

import { useState, useTransition } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Loader2, Plus, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormField } from "@/components/properties/form-field";
import { DocumentUploadField } from "@/components/properties/document-upload-field";
import { formatTaka, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { isHotelType } from "@/lib/property-types";
import { updateUnitStatus } from "@/lib/actions/units";
import { AddTenantWarningPanel, useAddTenantSubmit } from "@/components/properties/add-tenant-warning";
import { VacateTenantDialog } from "@/components/properties/vacate-tenant-dialog";
import { ShiftTenantDialog } from "@/components/properties/shift-tenant-dialog";
import { isCombinedUnitLabel } from "@/lib/unit-label-key";
import { SplitUnitDialog } from "@/components/properties/split-unit-dialog";
import type { PropertyDetail } from "@/lib/properties-data";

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
  const [tenantMode, setTenantMode] = useState<"existing" | "new">("existing");
  const [newTenantType, setNewTenantType] = useState<"INDIVIDUAL" | "BUSINESS">("INDIVIDUAL");
  const [downpaymentMethod, setDownpaymentMethod] = useState("CASH");
  const [serviceChargeType, setServiceChargeType] = useState("NONE");
  const [serviceChargeValue, setServiceChargeValue] = useState("");
  const [isPending, startTransition] = useTransition();
  const addTenant = useAddTenantSubmit();
  const [existingTenantId, setExistingTenantId] = useState("");
  const [mountedAt] = useState(Date.now);
  const isHotel = isHotelType(propertyType);

  const vacantDays = unit.vacantSince
    ? Math.max(0, Math.floor((mountedAt - new Date(unit.vacantSince).getTime()) / 86_400_000))
    : null;

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setShowAddTenant(false);
      setTenantMode("existing");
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
                <form
                  onSubmit={addTenant.onSubmit}
                  onChange={addTenant.clearWarning}
                  className="flex flex-col gap-3 rounded-lg border p-3"
                >
                  <input type="hidden" name="unitId" value={unit.id} />
                  <input type="hidden" name="propertyId" value={propertyId} />
                  <input type="hidden" name="tenantMode" value={tenantMode} />
                  <input
                    type="hidden"
                    name="serviceChargeType"
                    value={serviceChargeType === "NONE" ? "" : serviceChargeType}
                  />
                  <p className="text-xs font-semibold">{t("addTenantToUnit")}</p>

                  <Tabs value={tenantMode} onValueChange={(v) => setTenantMode(v as "existing" | "new")}>
                    <TabsList className="h-8">
                      <TabsTrigger value="existing" className="text-xs">
                        {t("useExistingTenant")}
                      </TabsTrigger>
                      <TabsTrigger value="new" className="text-xs">
                        {t("addNewTenant")}
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>

                  {tenantMode === "existing" ? (
                    <FormField label={t("tenant")} htmlFor="tenantId" required>
                      <input type="hidden" name="tenantId" value={existingTenantId} />
                      <Select
                        value={existingTenantId}
                        onValueChange={(v) => {
                          setExistingTenantId(v ?? "");
                          addTenant.clearWarning();
                        }}
                        items={tenants.map((tn) => ({ value: tn.id, label: tn.name }))}
                      >
                        <SelectTrigger id="tenantId" className="w-full">
                          <SelectValue placeholder={t("selectTenant")} />
                        </SelectTrigger>
                        <SelectContent>
                          {tenants.map((tn) => (
                            <SelectItem key={tn.id} value={tn.id}>
                              {tn.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormField>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <FormField label={t("tenantName")} htmlFor="newTenantName" required className="sm:col-span-2">
                        <Input id="newTenantName" name="newTenantName" required={tenantMode === "new"} />
                      </FormField>
                      <FormField label={t("tenantContact")} htmlFor="newTenantContact">
                        <Input id="newTenantContact" name="newTenantContact" />
                      </FormField>
                      <FormField label={t("tenantOccupation")} htmlFor="newTenantOccupation">
                        <Input id="newTenantOccupation" name="newTenantOccupation" />
                      </FormField>
                      <FormField label={t("tenantType")} htmlFor="newTenantType">
                        <input type="hidden" name="newTenantType" value={newTenantType} />
                        <Select
                          value={newTenantType}
                          onValueChange={(v) => setNewTenantType(v as "INDIVIDUAL" | "BUSINESS")}
                          items={[
                            { value: "INDIVIDUAL", label: t("tenantTypeIndividual") },
                            { value: "BUSINESS", label: t("tenantTypeBusiness") },
                          ]}
                        >
                          <SelectTrigger id="newTenantType" className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="INDIVIDUAL">{t("tenantTypeIndividual")}</SelectItem>
                            <SelectItem value="BUSINESS">{t("tenantTypeBusiness")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormField>
                      {newTenantType === "INDIVIDUAL" ? (
                        <FormField label={t("nidNumber")} htmlFor="newTenantNid">
                          <Input id="newTenantNid" name="newTenantNid" />
                        </FormField>
                      ) : (
                        <FormField label={t("businessRegistrationNumber")} htmlFor="newTenantRegistration">
                          <Input id="newTenantRegistration" name="newTenantRegistration" />
                        </FormField>
                      )}
                      {newTenantType === "INDIVIDUAL" ? (
                        <FormField label={t("nidPhoto")} htmlFor="nidDocumentUpload">
                          <DocumentUploadField
                            urlFieldName="nidDocumentUrl"
                            typeFieldName="nidDocumentFileType"
                            label={t("uploadNidPhoto")}
                          />
                        </FormField>
                      ) : null}
                      <FormField label={t("tenantPhoto")} htmlFor="tenantPhotoUpload">
                        <DocumentUploadField
                          urlFieldName="tenantPhotoUrl"
                          typeFieldName="tenantPhotoFileType"
                          label={t("uploadTenantPhoto")}
                        />
                      </FormField>
                    </div>
                  )}

                  <Separator />

                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField label={t("leaseMonthlyRent")} htmlFor="monthlyRentAmount" required>
                      <Input
                        id="monthlyRentAmount"
                        name="monthlyRentAmount"
                        type="number"
                        step="any"
                        min={0}
                        required
                        defaultValue={unit.tenantDefaultRentAmount ?? ""}
                      />
                    </FormField>
                    <FormField label={t("leaseDownpayment")} htmlFor="initialDownpaymentAmount">
                      <Input
                        id="initialDownpaymentAmount"
                        name="initialDownpaymentAmount"
                        type="number"
                        step="any"
                        min={0}
                        defaultValue={unit.tenantDefaultDownpaymentAmount ?? ""}
                      />
                    </FormField>
                    <FormField label={t("paymentMethod")} htmlFor="unitAddTenantDownpaymentMethod">
                      <input type="hidden" name="downpaymentMethod" value={downpaymentMethod} />
                      <Select
                        value={downpaymentMethod}
                        onValueChange={(v) => setDownpaymentMethod(v ?? "NONE")}
                        items={[
                          { value: "NONE", label: t("noPaymentRecord") },
                          { value: "CASH", label: t("paymentMethodCash") },
                          { value: "BKASH", label: t("paymentMethodBkash") },
                          { value: "NAGAD", label: t("paymentMethodNagad") },
                          { value: "BANK", label: t("paymentMethodBank") },
                          { value: "OTHER", label: t("paymentMethodOther") },
                        ]}
                      >
                        <SelectTrigger id="unitAddTenantDownpaymentMethod" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="NONE">{t("noPaymentRecord")}</SelectItem>
                          <SelectItem value="CASH">{t("paymentMethodCash")}</SelectItem>
                          <SelectItem value="BKASH">{t("paymentMethodBkash")}</SelectItem>
                          <SelectItem value="NAGAD">{t("paymentMethodNagad")}</SelectItem>
                          <SelectItem value="BANK">{t("paymentMethodBank")}</SelectItem>
                          <SelectItem value="OTHER">{t("paymentMethodOther")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormField>
                    <FormField label={t("serviceChargeTypeLabel")} htmlFor="serviceChargeType">
                      <Select
                        value={serviceChargeType}
                        onValueChange={(v) => setServiceChargeType(v ?? "NONE")}
                        items={[
                          { value: "NONE", label: t("serviceChargeNone") },
                          { value: "FLAT", label: t("serviceChargeFlat") },
                          { value: "PERCENTAGE", label: t("serviceChargePercentage") },
                        ]}
                      >
                        <SelectTrigger id="serviceChargeType" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="NONE">{t("serviceChargeNone")}</SelectItem>
                          <SelectItem value="FLAT">{t("serviceChargeFlat")}</SelectItem>
                          <SelectItem value="PERCENTAGE">{t("serviceChargePercentage")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormField>
                    {serviceChargeType !== "NONE" ? (
                      <FormField
                        label={
                          serviceChargeType === "PERCENTAGE"
                            ? t("serviceChargeValuePercent")
                            : t("serviceChargeValueFlat")
                        }
                        htmlFor="serviceChargeValue"
                        required
                      >
                        <Input
                          id="serviceChargeValue"
                          name="serviceChargeValue"
                          type="number"
                          step="any"
                          min={0}
                          max={serviceChargeType === "PERCENTAGE" ? 100 : undefined}
                          required
                          value={serviceChargeValue}
                          onChange={(e) => setServiceChargeValue(e.target.value)}
                        />
                      </FormField>
                    ) : (
                      <div />
                    )}

                    <FormField label={t("leaseStartDate")} htmlFor="startDate" required>
                      <Input id="startDate" name="startDate" type="date" required />
                    </FormField>
                    <FormField label={t("leaseEndDateOptional")} htmlFor="endDate">
                      <Input id="endDate" name="endDate" type="date" />
                    </FormField>
                    <FormField label={t("leaseNotes")} htmlFor="leaseNotes" className="sm:col-span-2">
                      <Textarea id="leaseNotes" name="notes" rows={2} />
                    </FormField>
                    <FormField label={t("uploadAgreementCopy")} htmlFor="agreementDocumentUpload" className="sm:col-span-2">
                      <DocumentUploadField
                        urlFieldName="agreementDocumentUrl"
                        typeFieldName="agreementDocumentFileType"
                      />
                    </FormField>
                  </div>

                  {addTenant.warning ? (
                    <AddTenantWarningPanel
                      warning={addTenant.warning}
                      isPending={addTenant.isPending}
                      resubmit={addTenant.resubmit}
                      onUseExisting={(id) => {
                        setTenantMode("existing");
                        setExistingTenantId(id);
                      }}
                    />
                  ) : null}

                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setShowAddTenant(false)}>
                      {t("cancel")}
                    </Button>
                    <Button type="submit" size="sm" disabled={addTenant.isPending}>
                      {addTenant.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                      {t("addTenant")}
                    </Button>
                  </div>
                </form>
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
            <form
              action={(formData: FormData) => startTransition(() => updateUnitStatus(formData))}
            >
              <input type="hidden" name="unitId" value={unit.id} />
              <input type="hidden" name="propertyId" value={propertyId} />
              <input type="hidden" name="status" value={unit.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"} />
              <Button
                type="submit"
                variant="outline"
                size="sm"
                disabled={isPending}
                className={unit.status === "ACTIVE" ? "text-destructive hover:text-destructive" : ""}
              >
                {isPending ? <Loader2 className="size-3.5 animate-spin" /> : null}
                {unit.status === "ACTIVE" ? t("deactivateUnit") : t("activateUnit")}
              </Button>
            </form>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
