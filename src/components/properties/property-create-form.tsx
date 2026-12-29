"use client";

import { dhakaTodayISO } from "@/lib/dhaka-time";
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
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
import { FormField } from "@/components/properties/form-field";
import { MoreFields, StepForm } from "@/components/properties/step-form";
import { OwnerPicker } from "@/components/properties/owner-picker";
import { DocumentUploadField } from "@/components/properties/document-upload-field";
import { PropertyTypePicker } from "@/components/properties/property-type-picker";
import { isHotelType } from "@/lib/property-types";
import { UnitOverridesTable } from "@/components/properties/unit-overrides-table";
import { createProperty } from "@/lib/actions/properties";
import { MAX_UNITS_PER_FORM, unitCountNeedsConfirmation } from "@/lib/unit-limits";
import { formatTaka } from "@/lib/format";
import { useSafeSubmit } from "@/hooks/use-safe-submit";

export function PropertyCreateForm({ owners }: { owners: { id: string; name: string }[] }) {
  const t = useTranslations("Properties");
  const { isPending, onSubmit } = useSafeSubmit(t("createdToast"));

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [type, setType] = useState("");
  const [unitCount, setUnitCount] = useState("1");
  const [sizeValue, setSizeValue] = useState("");
  const [sizeUnit, setSizeUnit] = useState("sqft");
  const [rentMode, setRentMode] = useState<"perUnit" | "fixed">("perUnit");
  const [downpaymentMethod, setDownpaymentMethod] = useState("CASH");
  const [ownerRentAmount, setOwnerRentAmount] = useState("");
  const [ownerDownpaymentAmount, setOwnerDownpaymentAmount] = useState("");
  const [tenantDefaultRentAmount, setTenantDefaultRentAmount] = useState("");
  const [tenantDefaultDownpaymentAmount, setTenantDefaultDownpaymentAmount] = useState("");
  const [tenantDefaultNightlyRateAmount, setTenantDefaultNightlyRateAmount] = useState("");
  const [fixedMonthlyRentAmount, setFixedMonthlyRentAmount] = useState("");
  const isHotel = isHotelType(type);

  const monthlyOwnerRentPreview = useMemo(() => {
    if (rentMode === "fixed") return Number(fixedMonthlyRentAmount) || 0;
    return (Number(ownerRentAmount) || 0) * (Number(unitCount) || 0);
  }, [rentMode, fixedMonthlyRentAmount, ownerRentAmount, unitCount]);

  return (
    <StepForm
      isPending={isPending}
      submitLabel={t("create")}
      className="rounded-xl border bg-card p-4 sm:p-6"
      onSubmit={onSubmit(async (formData: FormData) => {
        const count = Number(formData.get("unitCount"));
        if (unitCountNeedsConfirmation(count) && !window.confirm(t("confirmManyUnits", { count }))) return;
        await createProperty(formData);
      })}
      steps={[
        {
          title: t("stepMarket"),
          missing: type.trim() ? null : t("stepNeedType"),
          content: (
            <div className="grid grid-cols-1 gap-4">
              <FormField label={t("name")} htmlFor="name" required>
                <Input
                  id="name"
                  name="name"
                  placeholder={t("namePlaceholder")}
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </FormField>
              <FormField label={t("type")} htmlFor="type" required>
                <input type="hidden" name="type" value={type} />
                <PropertyTypePicker value={type} onChange={setType} />
              </FormField>
              <FormField label={t("address")} htmlFor="address">
                <Input
                  id="address"
                  name="address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </FormField>
              <div className="border-t pt-4">
                <p className="mb-2 text-sm font-semibold">{t("ownerInfo")}</p>
                <OwnerPicker owners={owners} />
              </div>
              <MoreFields>
                <FormField label={t("notes")} htmlFor="notes" className="sm:col-span-2">
                  <Textarea id="notes" name="notes" rows={2} />
                </FormField>
              </MoreFields>
            </div>
          ),
        },
        {
          title: t("stepShops"),
          content: (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <input type="hidden" name="rentMode" value={rentMode} />
              <FormField label={t("unitTypeLabel")} htmlFor="unitTypeLabel" required>
                <Input id="unitTypeLabel" name="unitTypeLabel" placeholder={t("unitTypeLabelPlaceholder")} required />
              </FormField>
              <FormField label={t("unitCount")} htmlFor="unitCount" required>
                <Input
                  id="unitCount"
                  name="unitCount"
                  type="number"
                  min={1}
                  max={MAX_UNITS_PER_FORM}
                  step={1}
                  required
                  value={unitCount}
                  onChange={(e) => setUnitCount(e.target.value)}
                />
              </FormField>
              <FormField label={t("rentMode")} htmlFor="rentModeTabs" className="sm:col-span-2 sm:max-w-sm">
                <Tabs value={rentMode} onValueChange={(v) => setRentMode(v as "perUnit" | "fixed")}>
                  <TabsList className="h-8 w-full">
                    <TabsTrigger value="perUnit" className="flex-1 text-xs">
                      {t("perUnitRent")}
                    </TabsTrigger>
                    <TabsTrigger value="fixed" className="flex-1 text-xs">
                      {t("fixedTotalRent")}
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              </FormField>
              {rentMode === "fixed" ? (
                <FormField label={t("fixedMonthlyRentAmount")} htmlFor="fixedMonthlyRentAmount">
                  <Input
                    id="fixedMonthlyRentAmount"
                    name="fixedMonthlyRentAmount"
                    type="number"
                    step="any"
                    min={0}
                    value={fixedMonthlyRentAmount}
                    onChange={(e) => setFixedMonthlyRentAmount(e.target.value)}
                  />
                  <p className="mt-1 text-xs text-muted-foreground">{t("fixedRentHint")}</p>
                </FormField>
              ) : (
                <FormField
                  label={t("ownerRentAmount")}
                  htmlFor="ownerRentAmount"
                  required
                >
                  <Input
                    id="ownerRentAmount"
                    name="ownerRentAmount"
                    type="number"
                    step="any"
                    min={0}
                    required
                    value={ownerRentAmount}
                    onChange={(e) => setOwnerRentAmount(e.target.value)}
                  />
                </FormField>
              )}
              <FormField label={t("tenantDefaultRentAmount")} htmlFor="tenantDefaultRentAmount">
                <Input
                  id="tenantDefaultRentAmount"
                  name="tenantDefaultRentAmount"
                  type="number"
                  step="any"
                  min={0}
                  value={tenantDefaultRentAmount}
                  onChange={(e) => setTenantDefaultRentAmount(e.target.value)}
                />
              </FormField>
              {isHotel ? (
                <FormField label={t("tenantDefaultNightlyRateAmount")} htmlFor="tenantDefaultNightlyRateAmount" className="sm:col-span-2">
                  <Input
                    id="tenantDefaultNightlyRateAmount"
                    name="tenantDefaultNightlyRateAmount"
                    type="number"
                    step="any"
                    min={0}
                    value={tenantDefaultNightlyRateAmount}
                    onChange={(e) => setTenantDefaultNightlyRateAmount(e.target.value)}
                  />
                </FormField>
              ) : null}
              <p className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-sm sm:col-span-2">
                {t("monthlyOwnerRent")}
                <span className="font-mono text-base font-semibold tabular-nums">{formatTaka(monthlyOwnerRentPreview)}</span>
              </p>
              <div className="sm:col-span-2">
                <MoreFields>
                  <FormField label={t("sizeValue")} htmlFor="sizeValue">
                    <Input
                      id="sizeValue"
                      name="sizeValue"
                      type="number"
                      step="any"
                      min={0}
                      value={sizeValue}
                      onChange={(e) => setSizeValue(e.target.value)}
                    />
                  </FormField>
                  <FormField label={t("sizeUnit")} htmlFor="sizeUnit">
                    <Input id="sizeUnit" name="sizeUnit" value={sizeUnit} onChange={(e) => setSizeUnit(e.target.value)} />
                  </FormField>
                  {rentMode === "perUnit" ? (
                    <FormField label={t("ownerDownpaymentAmount")} htmlFor="ownerDownpaymentAmount">
                      <Input
                        id="ownerDownpaymentAmount"
                        name="ownerDownpaymentAmount"
                        type="number"
                        step="any"
                        min={0}
                        value={ownerDownpaymentAmount}
                        onChange={(e) => setOwnerDownpaymentAmount(e.target.value)}
                      />
                    </FormField>
                  ) : (
                    <FormField
                      label={t("ownerRentAmount")}
                      htmlFor="ownerRentAmount"
                    >
                      <Input
                        id="ownerRentAmount"
                        name="ownerRentAmount"
                        type="number"
                        step="any"
                        min={0}
                        value={ownerRentAmount}
                        onChange={(e) => setOwnerRentAmount(e.target.value)}
                      />
                      <p className="mt-1 text-xs text-muted-foreground">{t("ownerRentAmountOptionalHint")}</p>
                    </FormField>
                  )}
                  <FormField label={t("tenantDefaultDownpaymentAmount")} htmlFor="tenantDefaultDownpaymentAmount">
                    <Input
                      id="tenantDefaultDownpaymentAmount"
                      name="tenantDefaultDownpaymentAmount"
                      type="number"
                      step="any"
                      min={0}
                      value={tenantDefaultDownpaymentAmount}
                      onChange={(e) => setTenantDefaultDownpaymentAmount(e.target.value)}
                    />
                  </FormField>
                  <div className="sm:col-span-2">
                    <UnitOverridesTable
                      unitCount={Number(unitCount) || 0}
                      defaultSizeValue={sizeValue}
                      defaultSizeUnit={sizeUnit}
                      defaultOwnerRent={ownerRentAmount}
                      defaultOwnerDownpayment={ownerDownpaymentAmount}
                      defaultTenantRent={tenantDefaultRentAmount}
                      defaultTenantDownpayment={tenantDefaultDownpaymentAmount}
                      defaultNightlyRate={tenantDefaultNightlyRateAmount}
                      showOwnerRent={rentMode === "perUnit"}
                      showNightlyRate={isHotel}
                      onCountChange={(count) => setUnitCount(String(count))}
                    />
                  </div>
                </MoreFields>
              </div>
            </div>
          ),
        },
        {
          title: t("stepAgreement"),
          content: (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label={t("startDate")} htmlFor="startDate" required>
                <Input
                  id="startDate"
                  name="startDate"
                  type="date"
                  required
                  defaultValue={dhakaTodayISO()}
                />
              </FormField>
              <FormField label={t("endDate")} htmlFor="endDate">
                <Input id="endDate" name="endDate" type="date" />
              </FormField>
              {rentMode === "fixed" ? (
                <>
                  <FormField label={t("downpaymentAmount")} htmlFor="downpaymentAmount">
                    <Input id="downpaymentAmount" name="downpaymentAmount" type="number" step="any" min={0} />
                  </FormField>
                  <FormField label={t("paymentMethod")} htmlFor="downpaymentMethod">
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
                      <SelectTrigger id="downpaymentMethod" className="w-full">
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
                </>
              ) : (
                <p className="text-xs text-muted-foreground sm:col-span-2">{t("perUnitDownpaymentHint")}</p>
              )}
              <div className="sm:col-span-2">
                <MoreFields>
                  <FormField label={t("agreementNotes")} htmlFor="agreementNotes" className="sm:col-span-2">
                    <Textarea id="agreementNotes" name="agreementNotes" rows={2} />
                  </FormField>
                  <FormField label={t("uploadDocument")} htmlFor="documentUpload" className="sm:col-span-2">
                    <DocumentUploadField />
                  </FormField>
                </MoreFields>
              </div>
            </div>
          ),
        },
      ]}
    />
  );
}
