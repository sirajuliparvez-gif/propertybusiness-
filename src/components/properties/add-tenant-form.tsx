"use client";

import { useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { UserCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormField } from "@/components/properties/form-field";
import { MoreFields, StepForm } from "@/components/properties/step-form";
import { DocumentUploadField } from "@/components/properties/document-upload-field";
import { PaymentMethodPicker } from "@/components/properties/payment-method-picker";
import { AddTenantWarningPanel, useAddTenantSubmit } from "@/components/properties/add-tenant-warning";
import { searchTenants } from "@/lib/tenant-match";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import type { AllTenantsData } from "@/lib/tenants-data";

export type AddTenantProperty = AllTenantsData["propertiesWithVacantUnits"][number];
export type ExistingTenant = { id: string; name: string; contactInfo: string | null };

// Who takes the shop. One place to type the name and the phone; anyone already on record who
// fits shows up underneath, and pressing them gives the shop to that same person.
function TenantPicker({ tenants, tenantId, onPick }: {
  tenants: ExistingTenant[];
  tenantId: string;
  onPick: (id: string) => void;
}) {
  const t = useTranslations("Properties");
  const id = useId();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const picked = tenants.find((tn) => tn.id === tenantId);
  const matches = useMemo(() => searchTenants(tenants, name, phone), [tenants, name, phone]);

  if (picked) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/5 p-3 sm:col-span-2">
        <input type="hidden" name="tenantMode" value="existing" />
        <input type="hidden" name="tenantId" value={picked.id} />
        <div className="flex items-center gap-2">
          <UserCheck className="size-4 text-primary" />
          <div>
            <p className="text-xs text-muted-foreground">{t("addTenantPickedTitle")}</p>
            <p className="font-semibold">
              {picked.name}
              {picked.contactInfo ? <span className="ms-2 font-mono text-xs font-normal text-muted-foreground">{picked.contactInfo}</span> : null}
            </p>
          </div>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => onPick("")}>
          <X className="size-3.5" />
          {t("addTenantPickOther")}
        </Button>
      </div>
    );
  }

  return (
    <>
      <input type="hidden" name="tenantMode" value="new" />
      <FormField label={t("tenantName")} htmlFor={`${id}-name`} required>
        <Input id={`${id}-name`} name="newTenantName" required autoComplete="off"
          value={name} onChange={(e) => setName(e.target.value)} />
      </FormField>
      <FormField label={t("addTenantPhone")} htmlFor={`${id}-phone`}>
        <Input id={`${id}-phone`} name="newTenantContact" inputMode="tel" autoComplete="off"
          value={phone} onChange={(e) => setPhone(e.target.value)} />
      </FormField>
      {matches.length ? (
        <div className="grid gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 sm:col-span-2" aria-live="polite">
          <p className="text-sm font-medium">{t("addTenantMatchesTitle")}</p>
          {matches.map((match) => (
            <Button key={match.id} type="button" size="sm" variant="outline" className="h-auto justify-start py-1.5"
              onClick={() => onPick(match.id)}>
              <UserCheck className="size-3.5" />
              {match.name}
              {match.contactInfo ? <span className="font-mono text-xs text-muted-foreground">· {match.contactInfo}</span> : null}
            </Button>
          ))}
          <p className="text-xs text-muted-foreground">{t("addTenantMatchesHint")}</p>
        </div>
      ) : (
        <p className="-mt-1 text-xs text-muted-foreground sm:col-span-2">{t("addTenantSearchHint")}</p>
      )}
    </>
  );
}

// The one form for giving a shop to a tenant, new or already on record. On a unit's own popup
// the shop is fixed (`fixedUnit`); elsewhere the market and one or more shops are picked here.
export function AddTenantForm({
  properties,
  existingTenants,
  initialPropertyId,
  initialUnitId,
  initialTenantId,
  initialStartDate,
  returnTo,
  fixedUnit = false,
  onCancel,
}: {
  properties: AddTenantProperty[];
  existingTenants: ExistingTenant[];
  initialPropertyId?: string;
  initialUnitId?: string;
  initialTenantId?: string;
  initialStartDate?: string;
  returnTo?: string;
  fixedUnit?: boolean;
  onCancel: () => void;
}) {
  const t = useTranslations("Properties");
  const id = useId();
  const { onSubmit, resubmit, warning, isPending, clearWarning } = useAddTenantSubmit();
  const initialProperty = properties.find((p) => p.id === initialPropertyId) ?? (properties.length === 1 ? properties[0] : undefined);
  const initialUnit = initialProperty?.units.find((u) => u.id === initialUnitId) ?? initialProperty?.units[0];
  const [propertyId, setPropertyId] = useState(initialProperty?.id ?? "");
  // One tenant can take several units at once. Nothing is ticked unless the choice is obvious,
  // so ticking others never drags an unwanted unit along.
  const [unitIds, setUnitIds] = useState<string[]>(
    initialUnit && (fixedUnit || initialUnit.id === initialUnitId || initialProperty?.units.length === 1) ? [initialUnit.id] : []
  );
  // Only what the person typed; anything untouched shows the unit's own default.
  const [terms, setTerms] = useState<Record<string, { rent?: string; advance?: string }>>({});
  const [tenantId, setTenantId] = useState(existingTenants.some((tn) => tn.id === initialTenantId) ? initialTenantId! : "");
  const [newTenantType, setNewTenantType] = useState<"INDIVIDUAL" | "BUSINESS">("INDIVIDUAL");
  const [downpaymentMethod, setDownpaymentMethod] = useState("CASH");

  const unitsForProperty = useMemo(
    () => properties.find((p) => p.id === propertyId)?.units ?? [],
    [properties, propertyId]
  );
  const chosenUnits = unitsForProperty.filter((u) => unitIds.includes(u.id));
  // How the advance was paid only matters when there is an advance.
  const hasAdvance = chosenUnits.some((u) => Number(terms[u.id]?.advance ?? u.tenantDefaultDownpaymentAmount ?? 0) > 0);
  const setTerm = (unitId: string, key: "rent" | "advance", value: string) =>
    setTerms((all) => ({ ...all, [unitId]: { ...all[unitId], [key]: value } }));

  function handlePropertyChange(v: string | null) {
    const next = v ?? "";
    setPropertyId(next);
    clearWarning();
    const units = properties.find((p) => p.id === next)?.units ?? [];
    setUnitIds(units.length === 1 ? [units[0].id] : []);
  }

  function toggleUnit(unitId: string, on: boolean) {
    setUnitIds((ids) => (on ? [...ids, unitId] : ids.filter((item) => item !== unitId)));
    clearWarning();
  }

  function pickTenant(next: string) {
    setTenantId(next);
    clearWarning();
  }

  return (
    <StepForm onSubmit={onSubmit} onChange={clearWarning} onCancel={onCancel} isPending={isPending} submitLabel={t("addTenant")}
      steps={[
        ...(fixedUnit ? [] : [{
          title: t("stepShop"), missing: propertyId && chosenUnits.length ? null : t("stepNeedShop"),
          content: (
            <div className="grid grid-cols-1 gap-3">
          <FormField label={t("propertyLabel")} htmlFor={`${id}-property`} required className="sm:col-span-2">
            <Select
              value={propertyId}
              onValueChange={handlePropertyChange}
              items={properties.map((p) => ({ value: p.id, label: p.name }))}
            >
              <SelectTrigger id={`${id}-property`} className="w-full">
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

          {propertyId ? <fieldset className="min-w-0 sm:col-span-2">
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
          </fieldset> : null}
            </div>
          ),
        }]),
        {
          title: t("stepTenant"),
          content: (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <TenantPicker tenants={existingTenants} tenantId={tenantId} onPick={pickTenant} />
              {tenantId ? null : (
                <div className="sm:col-span-2">
                  <MoreFields>
              <FormField label={t("tenantOccupation")} htmlFor={`${id}-occupation`}>
                <Input id={`${id}-occupation`} name="newTenantOccupation" />
              </FormField>
              <FormField label={t("tenantType")} htmlFor={`${id}-type`}>
                <input type="hidden" name="newTenantType" value={newTenantType} />
                <Select
                  value={newTenantType}
                  onValueChange={(v) => setNewTenantType(v as "INDIVIDUAL" | "BUSINESS")}
                  items={[
                    { value: "INDIVIDUAL", label: t("tenantTypeIndividual") },
                    { value: "BUSINESS", label: t("tenantTypeBusiness") },
                  ]}
                >
                  <SelectTrigger id={`${id}-type`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="INDIVIDUAL">{t("tenantTypeIndividual")}</SelectItem>
                    <SelectItem value="BUSINESS">{t("tenantTypeBusiness")}</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              {newTenantType === "INDIVIDUAL" ? (
                <FormField label={t("nidNumber")} htmlFor={`${id}-nid`}>
                  <Input id={`${id}-nid`} name="newTenantNid" />
                </FormField>
              ) : (
                <FormField label={t("businessRegistrationNumber")} htmlFor={`${id}-registration`}>
                  <Input id={`${id}-registration`} name="newTenantRegistration" />
                </FormField>
              )}
              {newTenantType === "INDIVIDUAL" ? (
                <FormField label={t("nidPhoto")} htmlFor={`${id}-nid-upload`}>
                  <DocumentUploadField urlFieldName="nidDocumentUrl" typeFieldName="nidDocumentFileType" label={t("uploadNidPhoto")} />
                </FormField>
              ) : null}
              <FormField label={t("tenantPhoto")} htmlFor={`${id}-photo-upload`}>
                <DocumentUploadField urlFieldName="tenantPhotoUrl" typeFieldName="tenantPhotoFileType" label={t("uploadTenantPhoto")} />
              </FormField>
                  </MoreFields>
                </div>
              )}
            </div>
          ),
        },
        {
          title: t("stepRent"),
          content: (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input type="hidden" name="propertyId" value={propertyId} />
              {returnTo ? <input type="hidden" name="returnTo" value={returnTo} /> : null}
      {chosenUnits.map((u) => {
        const rent = terms[u.id]?.rent ?? (u.tenantDefaultRentAmount != null ? String(u.tenantDefaultRentAmount) : "");
        const advance = terms[u.id]?.advance ?? (u.tenantDefaultDownpaymentAmount != null ? String(u.tenantDefaultDownpaymentAmount) : "");
        return (
          <fieldset key={u.id} className="grid min-w-0 gap-3 rounded-lg border p-3 sm:col-span-2 sm:grid-cols-2">
            <legend className="px-1 text-sm font-semibold">{t("unit")} {u.label}</legend>
            <input type="hidden" name="unitId" value={u.id} />
            <FormField label={t("leaseMonthlyRent")} htmlFor={`${id}-rent-${u.id}`} required>
              <Input id={`${id}-rent-${u.id}`} name="monthlyRentAmount" type="number" step="any" min={0} required
                value={rent} onChange={(e) => setTerm(u.id, "rent", e.target.value)} />
            </FormField>
            <FormField label={t("leaseDownpayment")} htmlFor={`${id}-advance-${u.id}`}>
              <Input id={`${id}-advance-${u.id}`} name="initialDownpaymentAmount" type="number" step="any" min={0}
                value={advance} onChange={(e) => setTerm(u.id, "advance", e.target.value)} />
            </FormField>
          </fieldset>
        );
      })}

      <FormField label={t("leaseStartDate")} htmlFor={`${id}-start`} required>
        <Input id={`${id}-start`} name="startDate" type="date" required defaultValue={initialStartDate ?? dhakaTodayISO()} />
      </FormField>
      {hasAdvance ? (
        <PaymentMethodPicker name="downpaymentMethod" value={downpaymentMethod} onChange={setDownpaymentMethod}
          label={t("addTenantAdvanceMethod")} className="sm:col-span-2" />
      ) : null}

              <div className="sm:col-span-2">
                <MoreFields>
          <FormField label={t("leaseEndDateOptional")} htmlFor={`${id}-end`}>
            <Input id={`${id}-end`} name="endDate" type="date" />
          </FormField>
          <FormField label={t("leaseNotes")} htmlFor={`${id}-notes`} className="sm:col-span-2">
            <Textarea id={`${id}-notes`} name="notes" rows={2} />
          </FormField>
          <FormField label={t("uploadAgreementCopy")} htmlFor={`${id}-agreement`} className="sm:col-span-2">
            <DocumentUploadField urlFieldName="agreementDocumentUrl" typeFieldName="agreementDocumentFileType" />
          </FormField>
                </MoreFields>
              </div>
            </div>
          ),
        },
      ]}>
      {warning ? (
        <AddTenantWarningPanel warning={warning} isPending={isPending} resubmit={resubmit} onUseExisting={pickTenant} />
      ) : null}
    </StepForm>
  );
}
