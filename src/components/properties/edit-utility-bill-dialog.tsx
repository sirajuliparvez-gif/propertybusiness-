"use client";

import { toast } from "sonner";
import type { UtilityType } from "@/generated/prisma/client";
import { utilityBillTypes } from "@/lib/utility-bill-defaults";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { Input } from "@/components/ui/input";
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
import { Checkbox } from "@/components/ui/checkbox";
import { FormField } from "@/components/properties/form-field";
import { PreviousMeterReadingField } from "@/components/properties/previous-meter-reading-field";
import { MeterLabelField } from "@/components/properties/meter-label-field";
import { dhakaISO } from "@/lib/dhaka-time";
import { formatTaka } from "@/lib/format";
import { updateUtilityBill, type UtilityBillErrorCode } from "@/lib/actions/utility-bills";
import { listPropertyUnits } from "@/lib/actions/units";
import { unitPickerLabel } from "@/lib/unit-label";

const NONE_VALUE = "NONE";


// What the edit form needs about a bill — deliberately narrower than
// UtilityBillRow so the invoice page's richer row shape fits too.
export type EditableUtilityBill = {
  id: string;
  propertyId: string;
  type: UtilityType;
  unitId?: string | null;
  unitLabel?: string | null;
  amount: number;
  paidAmount: number;
  paidByCompany: boolean;
  dueDate: Date | string;
  meterReading?: number | null;
  meterLabel?: string | null;
  // This bill's own predecessor in the meter chain, for the consumption hint.
  previousMeterReading?: number | null;
  previousMeterReadingOverride?: number | null;
};

// Corrections of a bill already in the system — same form as Add Bill, but
// prefilled, and a refusal (amount below what's already collected, unit of
// another property) shows up inside the dialog instead of throwing.
export function EditUtilityBillDialog({
  bill,
  returnTo,
  fixedUnitId,
  invoice,
  labelled = false,
}: {
  // Shows the word beside the icon.
  labelled?: boolean;
  bill: EditableUtilityBill;
  returnTo: string;
  // Same meaning as in AddUtilityBillDialog: the bill stays on this unit,
  // so the unit picker isn't rendered at all.
  fixedUnitId?: string;
  invoice?: { leaseId: string; month: string; startDate: string };
}) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const monthStart = invoice ? `${invoice.month}-01` : undefined;
  const [year, month] = invoice?.month.split("-").map(Number) ?? [];
  const monthEnd = invoice ? `${invoice.month}-${new Date(Date.UTC(year, month, 0)).getUTCDate()}` : undefined;
  const [open, setOpen] = useState(false);
  const { isPending, onSubmit } = useSafeSubmit(t("utilityBillUpdatedToast"));
  const [type, setType] = useState<UtilityType>(bill.type);
  const [unitId, setUnitId] = useState(fixedUnitId ?? bill.unitId ?? NONE_VALUE);
  const [paidByCompany, setPaidByCompany] = useState(bill.paidByCompany);
  const [meterReading, setMeterReading] = useState(
    bill.meterReading != null ? String(bill.meterReading) : ""
  );
  const [meterLabel, setMeterLabel] = useState(bill.meterLabel ?? "");
  const [amount, setAmount] = useState(String(bill.amount));
  const [manualPreviousReading, setManualPreviousReading] = useState<string | null>(
    bill.previousMeterReadingOverride == null ? null : String(bill.previousMeterReadingOverride)
  );
  const [error, setError] = useState<UtilityBillErrorCode | null>(null);
  const [units, setUnits] = useState<
    { id: string; label: string; unitTypeLabel: string; tenantName?: string | null }[] | null
  >(null);

  // Units are fetched on first open rather than passed in: the cross-
  // property Utility Bills page has no per-property unit list to hand down,
  // and loading them for every row up front would be one query per row.
  // `units` doubles as the "already fetched" guard, so a closed-then-
  // reopened dialog doesn't refire the request.
  useEffect(() => {
    if (!open || fixedUnitId || units) return;
    let cancelled = false;
    listPropertyUnits(bill.propertyId)
      .then((list) => {
        if (!cancelled) setUnits(list);
      })
      .catch(() => {
        // Network hiccup: keep the current unit selectable (so the value
        // the form submits can't silently change) instead of an empty list.
        if (!cancelled) {
          setUnits(
            bill.unitId
              ? [{ id: bill.unitId, label: bill.unitLabel ?? bill.unitId, unitTypeLabel: "", tenantName: null }]
              : []
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, fixedUnitId, units, bill.propertyId, bill.unitId, bill.unitLabel]);

  // The saved chain only applies while the bill stays on its own unit and meter.
  const previousReading = unitId === (fixedUnitId ?? bill.unitId ?? NONE_VALUE) && meterLabel.trim() === (bill.meterLabel ?? "")
    ? bill.previousMeterReading ?? null : null;
  const effectivePreviousReading = manualPreviousReading == null ? previousReading
    : manualPreviousReading === "" ? null : Number(manualPreviousReading);
  const consumption =
    meterReading && effectivePreviousReading != null ? Number(meterReading) - effectivePreviousReading : null;
  // A corrected reading leaves the money as it was, so the amount this bill's own rate gives is offered beside it.
  const billedUnits = bill.type === "ELECTRICITY" && bill.meterReading != null && bill.previousMeterReading != null
    ? bill.meterReading - bill.previousMeterReading : 0;
  const amountForReading = type === "ELECTRICITY" && consumption != null && consumption > 0 && billedUnits > 0 && bill.amount > 0
    && consumption !== billedUnits ? Math.round((bill.amount / billedUnits) * consumption * 100) / 100 : null;
  const isWater = type === "WATER";

  const typeLabels: Record<UtilityType, string> = {
    GAS: t("utilityTypeGas"),
    ELECTRICITY: t("utilityTypeElectricity"),
    WATER: t("utilityTypeWater"),
    WASTE: t("utilityTypeWaste"),
    SECURITY: t("utilityTypeSecurity"), SERVICE_TAX: t("utilityTypeServiceTax"),
    OTHER: t("utilityTypeOther"),
  };

  // Mirror of the Add form's rule: water is always the company's own cost,
  // and the meter reading only exists for electricity.
  function handleTypeChange(next: UtilityType) {
    setType(next);
    setPaidByCompany(next === "WATER");
    setMeterReading("");
    setManualPreviousReading(null);
  }

  const errorMessages: Record<UtilityBillErrorCode, string> = {
    billChanged: t("invoiceBillChanged"),
    utilityBillDuplicateMonth: t("utilityBillDuplicateMonth"),
    missingFields: t("billErrMissingFields"),
    notFound: t("billErrNotFound"),
    unitNotInProperty: t("billErrUnitNotInProperty"),
    amountBelowPaid: t("billErrAmountBelowPaid", { amount: formatTaka(bill.paidAmount) }),
    invalidMeterReading: t("utilityBillInvalidAmount"),
    hasPayments: t("billErrHasPayments", { amount: formatTaka(bill.paidAmount) }),
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setError(null);
      }}
    >
      <DialogTrigger
        render={
          <Button type="button" variant={labelled ? "ghost" : "outline"} size={labelled ? "default" : "icon-sm"} title={labelled ? undefined : t("editUtilityBill")} />
        }
      >
        <Pencil className="size-3.5" />
        <span className={labelled ? undefined : "sr-only"}>{t("editUtilityBill")}</span>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("editUtilityBill")}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={onSubmit((formData) => updateUtilityBill(formData, invoice), (res) => {
            if (!res.ok) {
              setError(res.error);
            } else if (invoice) {
              toast.success(t("utilityBillUpdatedToast"));
              setOpen(false);
              router.refresh();
            }
          })}
          className="grid gap-3 sm:grid-cols-2"
        >
          <input type="hidden" name="billId" value={bill.id} />
          <input type="hidden" name="propertyId" value={bill.propertyId} />
          <input type="hidden" name="type" value={type} />
          <input
            type="hidden"
            name="paidByCompany"
            value={isWater || paidByCompany ? "true" : "false"}
          />
          <input
            type="hidden"
            name="unitId"
            value={fixedUnitId ?? (unitId === NONE_VALUE ? "" : unitId)}
          />
          <input type="hidden" name="returnTo" value={returnTo} />

          <FormField
            label={t("utilityType")}
            htmlFor="editUtilityBillType"
            required
            className="sm:col-span-2"
          >
            <Select
              value={type}
              onValueChange={(v) => handleTypeChange((v ?? "OTHER") as UtilityType)}
              items={utilityBillTypes.map((k) => ({
                value: k,
                label: typeLabels[k],
              }))}
            >
              <SelectTrigger id="editUtilityBillType" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {utilityBillTypes.map((k) => (
                  <SelectItem key={k} value={k}>
                    {typeLabels[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <FormField label={t("amount")} htmlFor="editUtilityBillAmount" required>
            <Input
              id="editUtilityBillAmount"
              name="amount"
              type="number"
              step="any"
              min={0}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </FormField>
          <FormField label={t("billDueDate")} htmlFor="editUtilityBillDueDate" required>
            <Input
              id="editUtilityBillDueDate"
              name="dueDate"
              type="date"
              defaultValue={dhakaISO(bill.dueDate)}
              min={invoice && monthStart ? (invoice.startDate > monthStart ? invoice.startDate : monthStart) : undefined}
              max={monthEnd}
              required
            />
          </FormField>

          {type === "ELECTRICITY" ? (
            <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
              <MeterLabelField id="editUtilityBillMeterLabel" value={meterLabel} onChange={setMeterLabel} />
              <PreviousMeterReadingField id="editUtilityBillPreviousReading" automatic={previousReading}
                manual={manualPreviousReading} onChange={setManualPreviousReading} />
              <FormField label={t("currentMeterReading")} htmlFor="editUtilityBillMeterReading">
                <Input
                  id="editUtilityBillMeterReading"
                  name="meterReading"
                  type="number"
                  step="any"
                  min={manualPreviousReading ? Number(manualPreviousReading) : 0}
                  value={meterReading}
                  onChange={(e) => setMeterReading(e.target.value)}
                />
                {consumption != null ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("consumptionPreview", { units: consumption })}
                  </p>
                ) : null}
                {amountForReading != null && Number(amount) !== amountForReading ? (
                  <Button type="button" size="sm" variant="outline" className="mt-1.5 h-auto whitespace-normal py-1" onClick={() => setAmount(String(amountForReading))}>
                    {t("editBillAmountForReading", { amount: formatTaka(amountForReading, 2) })}
                  </Button>
                ) : null}
              </FormField>
            </div>
          ) : null}

          <label
            htmlFor="editUtilityBillPaidByCompany"
            className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm sm:col-span-2"
          >
            <Checkbox
              id="editUtilityBillPaidByCompany"
              checked={isWater || paidByCompany}
              disabled={isWater}
              onCheckedChange={(checked) => setPaidByCompany(checked === true)}
            />
            {isWater ? t("paidByCompanyWaterLocked") : t("paidByCompanyLabel")}
          </label>

          {fixedUnitId ? null : (
            <FormField
              label={t("unitOptional")}
              htmlFor="editUtilityBillUnit"
              className="sm:col-span-2"
            >
              {units == null ? (
                <p className="text-xs text-muted-foreground">{t("loadingUnits")}</p>
              ) : (
                <Select
                  value={unitId}
                  onValueChange={(v) => { setUnitId(v ?? NONE_VALUE); setManualPreviousReading(null); }}
                  items={[
                    { value: NONE_VALUE, label: t("noSpecificUnit") },
                    ...units.map((u) => ({ value: u.id, label: unitPickerLabel(u) })),
                  ]}
                >
                  <SelectTrigger id="editUtilityBillUnit" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE_VALUE}>{t("noSpecificUnit")}</SelectItem>
                    {units.map((u) => (
                    <SelectItem key={u.id} value={u.id} className="[&_span]:whitespace-normal">
                      {unitPickerLabel(u)}
                    </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </FormField>
          )}

          {error ? (
            <p className="text-sm text-destructive sm:col-span-2">{errorMessages[error]}</p>
          ) : null}

          <DialogFooter className="sm:col-span-2">
            <DialogClose render={<Button type="button" variant="outline" />}>
              {t("cancel")}
            </DialogClose>
            <Button type="submit" disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
