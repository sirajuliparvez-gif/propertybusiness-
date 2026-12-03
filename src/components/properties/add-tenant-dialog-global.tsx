"use client";

import { dhakaTodayISO } from "@/lib/dhaka-time";
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FormField } from "@/components/properties/form-field";
import { DocumentUploadField } from "@/components/properties/document-upload-field";
import { AddTenantWarningPanel, useAddTenantSubmit } from "@/components/properties/add-tenant-warning";
import type { AllTenantsData } from "@/lib/tenants-data";

export function AddTenantDialogGlobal({
  properties,
  existingTenants,
  initialPropertyId,
  initialUnitId,
  initialTenantId,
  initialStartDate,
  returnTo,
  triggerClassName,
  dismissTo,
}: {
  properties: AllTenantsData["propertiesWithVacantUnits"];
  existingTenants: { id: string; name: string; contactInfo: string | null }[];
  // Pre-selects a property/unit (e.g. from the Vacant Units page's per-card
  // "Add Tenant" button) instead of always defaulting to the first one.
  initialPropertyId?: string;
  initialUnitId?: string;
  // Pre-selects a tenant already on record and a start date — the "seat in another shop" link
  // shown after a move-out.
  initialTenantId?: string;
  initialStartDate?: string;
  returnTo?: string;
  triggerClassName?: string;
  // When set, the dialog opens straight away (a "+" shortcut link) and goes back here on close.
  dismissTo?: string;
}) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const { onSubmit, resubmit, warning, isPending, clearWarning } = useAddTenantSubmit();
  const initialProperty = properties.find((p) => p.id === initialPropertyId) ?? (properties.length === 1 ? properties[0] : undefined);
  const initialUnit = initialProperty?.units.find((u) => u.id === initialUnitId) ?? initialProperty?.units[0];
  const [propertyId, setPropertyId] = useState(initialProperty?.id ?? "");
  // One tenant can take several units at once. Nothing is ticked unless the choice is obvious,
  // so ticking others never drags an unwanted unit along.
  const [unitIds, setUnitIds] = useState<string[]>(
    initialUnit && (initialUnit.id === initialUnitId || initialProperty?.units.length === 1) ? [initialUnit.id] : []
  );
  // Only what the person typed; anything untouched shows the unit's own default.
  const [terms, setTerms] = useState<Record<string, { rent?: string; advance?: string; charge?: string }>>({});
  const knownInitialTenant = existingTenants.some((tn) => tn.id === initialTenantId);
  const [tenantMode, setTenantMode] = useState<"existing" | "new">(knownInitialTenant ? "existing" : "new");
  const [tenantId, setTenantId] = useState(knownInitialTenant ? initialTenantId! : "");
  const [newTenantType, setNewTenantType] = useState<"INDIVIDUAL" | "BUSINESS">("INDIVIDUAL");
  const [downpaymentMethod, setDownpaymentMethod] = useState("CASH");
  const [serviceChargeType, setServiceChargeType] = useState("NONE");
  const todayValue = dhakaTodayISO();

  const unitsForProperty = useMemo(
    () => properties.find((p) => p.id === propertyId)?.units ?? [],
    [properties, propertyId]
  );

  const chosenUnits = unitsForProperty.filter((u) => unitIds.includes(u.id));
  // How the advance was paid only matters when there is an advance.
  const hasAdvance = chosenUnits.some((u) => Number(terms[u.id]?.advance ?? u.tenantDefaultDownpaymentAmount ?? 0) > 0);
  const setTerm = (unitId: string, key: "rent" | "advance" | "charge", value: string) =>
    setTerms((all) => ({ ...all, [unitId]: { ...all[unitId], [key]: value } }));

  function handlePropertyChange(v: string | null) {
    const next = v ?? "";
    setPropertyId(next);
    clearWarning();
    const units = properties.find((p) => p.id === next)?.units ?? [];
    setUnitIds(units.length === 1 ? [units[0].id] : []);
  }

  function toggleUnit(id: string, on: boolean) {
    setUnitIds((ids) => (on ? [...ids, id] : ids.filter((item) => item !== id)));
    clearWarning();
  }

  return (
    <Dialog
      defaultOpen={dismissTo != null}
      onOpenChange={(open) => {
        if (!open && dismissTo) router.replace(dismissTo, { scroll: false });
      }}
    >
      <DialogTrigger render={<Button size="sm" className={triggerClassName} />}>
        <Plus className="size-3.5" />
        {t("addTenant")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("addTenant")}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={onSubmit}
          onChange={clearWarning}
          className="grid gap-3 sm:grid-cols-2"
        >
          <input type="hidden" name="propertyId" value={propertyId} />
          <input type="hidden" name="tenantMode" value={tenantMode} />
          <input type="hidden" name="serviceChargeType" value={serviceChargeType === "NONE" ? "" : serviceChargeType} />
          <input type="hidden" name="returnTo" value={returnTo ?? "/tenants"} />

          <FormField label={t("propertyLabel")} htmlFor="addTenantProperty" required>
            <Select
              value={propertyId}
              onValueChange={handlePropertyChange}
              items={properties.map((p) => ({ value: p.id, label: p.name }))}
            >
              <SelectTrigger id="addTenantProperty" className="w-full">
                <SelectValue placeholder={t("selectPropertyFirst")} />
              </SelectTrigger>
              <SelectContent>
                {properties.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <fieldset className="min-w-0 sm:col-span-2">
            <legend className="mb-1.5 text-sm font-medium">{t("addTenantUnits")} <span className="text-destructive">*</span></legend>
            <p className="mb-2 text-xs text-muted-foreground">{t("addTenantUnitsHint")}</p>
            <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">
              {unitsForProperty.map((u) => (
                <label key={u.id} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm has-[[data-checked]]:border-primary has-[[data-checked]]:bg-primary/5">
                  <Checkbox checked={unitIds.includes(u.id)} onCheckedChange={(on) => toggleUnit(u.id, on === true)} />
                  {u.label} · {u.unitTypeLabel}
                </label>
              ))}
            </div>
          </fieldset>

          {chosenUnits.map((u) => {
            const rent = terms[u.id]?.rent ?? (u.tenantDefaultRentAmount != null ? String(u.tenantDefaultRentAmount) : "");
            const advance = terms[u.id]?.advance ?? (u.tenantDefaultDownpaymentAmount != null ? String(u.tenantDefaultDownpaymentAmount) : "");
            return (
              <fieldset key={u.id} className="grid min-w-0 gap-3 rounded-lg border p-3 sm:col-span-2 sm:grid-cols-2">
                <legend className="px-1 text-sm font-semibold">{t("unit")} {u.label}</legend>
                <input type="hidden" name="unitId" value={u.id} />
                <FormField label={t("leaseMonthlyRent")} htmlFor={`addTenantRent-${u.id}`} required>
                  <Input id={`addTenantRent-${u.id}`} name="monthlyRentAmount" type="number" step="any" min={0} required
                    value={rent} onChange={(e) => setTerm(u.id, "rent", e.target.value)} />
                </FormField>
                <FormField label={t("leaseDownpayment")} htmlFor={`addTenantAdvance-${u.id}`}>
                  <Input id={`addTenantAdvance-${u.id}`} name="initialDownpaymentAmount" type="number" step="any" min={0}
                    value={advance} onChange={(e) => setTerm(u.id, "advance", e.target.value)} />
                </FormField>
                {serviceChargeType !== "NONE" ? (
                  <FormField label={serviceChargeType === "PERCENTAGE" ? t("serviceChargeValuePercent") : t("serviceChargeValueFlat")}
                    htmlFor={`addTenantCharge-${u.id}`} required>
                    <Input id={`addTenantCharge-${u.id}`} name="serviceChargeValue" type="number" step="any" min={0}
                      max={serviceChargeType === "PERCENTAGE" ? 100 : undefined} required
                      value={terms[u.id]?.charge ?? ""} onChange={(e) => setTerm(u.id, "charge", e.target.value)} />
                  </FormField>
                ) : null}
              </fieldset>
            );
          })}

          <div className="sm:col-span-2">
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
          </div>

          {tenantMode === "existing" ? (
            <FormField label={t("tenant")} htmlFor="addTenantExistingId" required className="sm:col-span-2">
              <input type="hidden" name="tenantId" value={tenantId} />
              <Select
                value={tenantId}
                onValueChange={(v) => {
                  setTenantId(v ?? "");
                  clearWarning();
                }}
                items={existingTenants.map((tn) => ({ value: tn.id, label: tn.name }))}
              >
                <SelectTrigger id="addTenantExistingId" className="w-full">
                  <SelectValue placeholder={t("selectTenant")} />
                </SelectTrigger>
                <SelectContent>
                  {existingTenants.map((tn) => (
                    <SelectItem key={tn.id} value={tn.id}>
                      {tn.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          ) : (
            <>
              <FormField label={t("tenantName")} htmlFor="addTenantNewName" required className="sm:col-span-2">
                <Input id="addTenantNewName" name="newTenantName" required={tenantMode === "new"} />
              </FormField>
              <FormField label={t("tenantContact")} htmlFor="addTenantNewContact">
                <Input id="addTenantNewContact" name="newTenantContact" />
              </FormField>
            </>
          )}

          <FormField label={t("leaseStartDate")} htmlFor="addTenantStartDate" required>
            <Input id="addTenantStartDate" name="startDate" type="date" required defaultValue={initialStartDate ?? todayValue} />
          </FormField>
          <FormField label={t("addTenantAdvanceMethod")} htmlFor="addTenantDownpaymentMethod" className={hasAdvance ? undefined : "hidden"}>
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
              <SelectTrigger id="addTenantDownpaymentMethod" className="w-full">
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
          <details className="rounded-lg border px-3 py-2 sm:col-span-2">
            <summary className="cursor-pointer py-1 text-sm font-medium">{t("addTenantMore")}</summary>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              {tenantMode === "new" ? (
                <>
                  <FormField label={t("tenantOccupation")} htmlFor="addTenantNewOccupation">
                    <Input id="addTenantNewOccupation" name="newTenantOccupation" />
                  </FormField>
                  <FormField label={t("tenantType")} htmlFor="addTenantNewType">
                    <input type="hidden" name="newTenantType" value={newTenantType} />
                    <Select
                      value={newTenantType}
                      onValueChange={(v) => setNewTenantType(v as "INDIVIDUAL" | "BUSINESS")}
                      items={[
                        { value: "INDIVIDUAL", label: t("tenantTypeIndividual") },
                        { value: "BUSINESS", label: t("tenantTypeBusiness") },
                      ]}
                    >
                      <SelectTrigger id="addTenantNewType" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="INDIVIDUAL">{t("tenantTypeIndividual")}</SelectItem>
                        <SelectItem value="BUSINESS">{t("tenantTypeBusiness")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                  {newTenantType === "INDIVIDUAL" ? (
                    <FormField label={t("nidNumber")} htmlFor="addTenantNewNid">
                      <Input id="addTenantNewNid" name="newTenantNid" />
                    </FormField>
                  ) : (
                    <FormField label={t("businessRegistrationNumber")} htmlFor="addTenantNewRegistration">
                      <Input id="addTenantNewRegistration" name="newTenantRegistration" />
                    </FormField>
                  )}
                  {newTenantType === "INDIVIDUAL" ? (
                    <FormField label={t("nidPhoto")} htmlFor="addTenantNidUpload">
                      <DocumentUploadField
                        urlFieldName="nidDocumentUrl"
                        typeFieldName="nidDocumentFileType"
                        label={t("uploadNidPhoto")}
                      />
                    </FormField>
                  ) : null}
                  <FormField label={t("tenantPhoto")} htmlFor="addTenantPhotoUpload">
                    <DocumentUploadField
                      urlFieldName="tenantPhotoUrl"
                      typeFieldName="tenantPhotoFileType"
                      label={t("uploadTenantPhoto")}
                    />
                  </FormField>
                </>
              ) : null}
              <FormField label={t("serviceChargeTypeLabel")} htmlFor="addTenantServiceChargeType">
                <Select
                  value={serviceChargeType}
                  onValueChange={(v) => setServiceChargeType(v ?? "NONE")}
                  items={[
                    { value: "NONE", label: t("serviceChargeNone") },
                    { value: "FLAT", label: t("serviceChargeFlat") },
                    { value: "PERCENTAGE", label: t("serviceChargePercentage") },
                  ]}
                >
                  <SelectTrigger id="addTenantServiceChargeType" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">{t("serviceChargeNone")}</SelectItem>
                    <SelectItem value="FLAT">{t("serviceChargeFlat")}</SelectItem>
                    <SelectItem value="PERCENTAGE">{t("serviceChargePercentage")}</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label={t("leaseEndDateOptional")} htmlFor="addTenantEndDate">
                <Input id="addTenantEndDate" name="endDate" type="date" />
              </FormField>
              <FormField label={t("leaseNotes")} htmlFor="addTenantNotes" className="sm:col-span-2">
                <Textarea id="addTenantNotes" name="notes" rows={2} />
              </FormField>
              <FormField label={t("uploadAgreementCopy")} htmlFor="addTenantAgreementUpload" className="sm:col-span-2">
                <DocumentUploadField urlFieldName="agreementDocumentUrl" typeFieldName="agreementDocumentFileType" />
              </FormField>
            </div>
          </details>

          {warning ? <AddTenantWarningPanel
              warning={warning}
              isPending={isPending}
              resubmit={resubmit}
              onUseExisting={(id) => {
                setTenantMode("existing");
                setTenantId(id);
              }}
            /> : null}

          <DialogFooter className="sm:col-span-2">
            <DialogClose render={<Button type="button" variant="outline" />}>
              {t("cancel")}
            </DialogClose>
            <Button type="submit" disabled={isPending || !propertyId || !chosenUnits.length}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-3.5" />}
              {t("addTenant")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
