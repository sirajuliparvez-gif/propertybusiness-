"use client";

import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { UtilityType } from "@/generated/prisma/client";
import { FormField } from "@/components/properties/form-field";
import { PreviousMeterReadingField } from "@/components/properties/previous-meter-reading-field";
import { MeterLabelField } from "@/components/properties/meter-label-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addTenantUtilityBills, getPreviousTenantMeterReading, updateUtilityBill } from "@/lib/actions/utility-bills";
import { electricityAmountAtRate } from "@/lib/electricity-consumption";
import { useBillDraft, useBillSaver, useBillSession } from "@/components/properties/bill-form-session";
import { formatTaka } from "@/lib/format";

export function InvoiceUtilityFields({
  leaseId, month, dueDate, type, label, fixedAmount, previous = null, bill, dateLabel, editAction, extraMeter = false,
}: {
  leaseId: string;
  month: string;
  dueDate: string;
  fixedAmount: string | null;
  type: UtilityType;
  label: string;
  previous?: number | null;
  // A new bill for an additional, named electricity meter (the unit's first meter stays unnamed).
  extraMeter?: boolean;
  dateLabel?: string;
  editAction?: ReactNode;
  bill?: {
    id: string;
    propertyId: string;
    unitId: string;
    amount: number;
    paidAmount: number;
    meterReading: number | null;
    meterLabel?: string | null;
    previousMeterReadingOverride: number | null;
  };
}) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const id = useId();
  const session = useBillSession();
  const scope = `utility:${leaseId}:${month}:${type}:${bill?.id ?? (extraMeter ? "new-meter" : "new")}:`;
  const [previousInput, setPreviousInput] = useBillDraft<string | null>(scope + "previous", null);
  const [current, setCurrent] = useBillDraft(scope + "current", bill?.meterReading?.toString() ?? "");
  const [manualAmount, setManualAmount] = useBillDraft(scope + "amount", bill?.amount.toString() ?? "");
  const [rate, setRate] = useBillDraft(scope + "rate", "");
  const [meterLabel, setMeterLabel] = useBillDraft(scope + "meter", "");
  const [lookup, setLookup] = useState<{ key: string; reading: number | null } | null>(null);
  const lookupKey = `${leaseId}|${dueDate}|${meterLabel.trim()}`;
  useEffect(() => {
    if (!extraMeter || !meterLabel.trim()) return;
    let active = true;
    getPreviousTenantMeterReading(leaseId, dueDate, meterLabel).then(
      (found) => { if (active) setLookup({ key: lookupKey, reading: found?.reading ?? null }); },
      () => { if (active) setLookup({ key: lookupKey, reading: null }); },
    );
    return () => { active = false; };
  }, [extraMeter, leaseId, dueDate, meterLabel, lookupKey]);
  const automaticPrevious = extraMeter ? (lookup?.key === lookupKey ? lookup.reading : null) : previous;
  const [savedNew, setSavedNew] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [pending, startTransition] = useTransition();
  const isElectricity = type === "ELECTRICITY";
  const usingRate = isElectricity && fixedAmount == null && rate !== "";
  const previousValue = previousInput ?? automaticPrevious?.toString() ?? "";
  const units = previousValue !== "" && current !== "" ? Number(current) - Number(previousValue) : null;
  const amount = fixedAmount != null ? String(bill?.amount ?? fixedAmount)
    : usingRate ? electricityAmountAtRate(units, rate) : manualAmount;
  // A saved electricity bill leads with its usage and amount, in large type.
  const showSummary = bill != null && isElectricity;
  const savedUnits = bill != null && bill.meterReading != null && previous != null ? bill.meterReading - previous : null;
  const belowPaid = bill != null && !!amount && Number(amount) < bill.paidAmount;
  const changed = bill == null || Number(amount) !== bill.amount ||
    (isElectricity && (current !== (bill.meterReading?.toString() ?? "") || previousInput !== null));
  const canSave = !savedNew && changed && (!extraMeter || !!meterLabel.trim()) && !!amount && Number.isFinite(Number(amount)) && Number(amount) >= (bill ? 0 : 0.01) &&
    (units == null || units >= 0) && !belowPaid;

  async function saveBill(data: FormData): Promise<boolean> {
    setFeedback("");
    try {
      if (bill) {
        const result = await updateUtilityBill(data, { leaseId, month, quickEdit: true });
        if (!result.ok) {
          setFeedback(result.error === "amountBelowPaid"
            ? t("billErrAmountBelowPaid", { amount: formatTaka(bill.paidAmount, 2) })
            : result.error === "billChanged" ? t("invoiceBillChanged") : t("utilityBillInvalidAmount"));
          return false;
        }
      } else {
        const result = await addTenantUtilityBills(leaseId, month, [data]);
        if (!result.ok) {
          if (result.error === "utilityBillDuplicateMonth") {
            toast.error(t(result.error));
            router.refresh();
          } else {
            setFeedback(t(result.error));
          }
          return false;
        }
      }
      session?.clear(scope);
      if (!bill) setSavedNew(true);
      toast.success(t("invoiceInlineBillSaved", { bill: label }));
      router.refresh();
      return true;
    } catch {
      setFeedback(t("utilityBillAddFailed"));
      return false;
    }
  }

  // "Prepare bill" saves whatever is still typed here, so nobody has to press Save first.
  const form = useRef<HTMLFormElement>(null);
  useBillSaver(scope, () => {
    const typed = session ? [...session.drafts.keys()].some((key) => key.startsWith(scope)) : false;
    const empty = !bill && !current && !manualAmount && !rate && previousInput == null;
    if (!typed || savedNew || empty || (bill && !changed)) return async () => true;
    if (!canSave || !form.current) return async () => false;
    const data = new FormData(form.current);
    return () => saveBill(data);
  });

  return (
    <form ref={form} className={isElectricity ? "grid gap-1.5 min-[900px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] min-[900px]:items-end min-[900px]:gap-x-2" : "grid gap-1.5"} action={(data) => {
      if (!canSave || pending || session?.blocked) return;
      startTransition(async () => { await saveBill(data); });
    }}>
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="dueDate" value={dueDate} />
      {bill ? (
        <>
          <input type="hidden" name="billId" value={bill.id} />
          <input type="hidden" name="propertyId" value={bill.propertyId} />
          <input type="hidden" name="unitId" value={bill.unitId} />
        </>
      ) : null}
      {showSummary ? (
        <p className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold tabular-nums min-[900px]:col-span-2" data-testid="electricity-bill-summary">
          {bill.meterLabel ? <span className="text-sm font-medium text-muted-foreground">{bill.meterLabel}</span> : null}
          <span>
            {savedUnits != null
              ? t("invoiceUsageBill", { units: new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(savedUnits), amount: formatTaka(bill.amount, Number.isInteger(bill.amount) ? 0 : 2) })
              : t("invoiceBillOnly", { amount: formatTaka(bill.amount, Number.isInteger(bill.amount) ? 0 : 2) })}
          </span>
          {dateLabel ? <span className="text-xs font-normal text-muted-foreground">{dateLabel}</span> : null}
        </p>
      ) : null}
      {extraMeter ? <MeterLabelField id={`${id}-meter`} value={meterLabel} onChange={setMeterLabel} /> : null}
      {isElectricity ? <fieldset disabled={pending} className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-3">
        <PreviousMeterReadingField id={`${id}-previous`} automatic={automaticPrevious} manual={previousInput}
          onChange={setPreviousInput} recordAutomatic={usingRate || bill?.previousMeterReadingOverride != null} />
        <FormField label={t("invoiceElectricityCurrent")} htmlFor={`${id}-current`}>
          <Input id={`${id}-current`} name="meterReading" type="number" step="any" min={0}
            value={current} onChange={(event) => setCurrent(event.target.value)} />
        </FormField>
        <FormField label={t("invoiceElectricityRate")} htmlFor={`${id}-rate`}>
          <Input id={`${id}-rate`} name="electricityUnitRate" type="number" step="any" min={0}
            value={rate} onChange={(event) => setRate(event.target.value)} disabled={fixedAmount != null} />
        </FormField>
      </fieldset> : null}
      <div className="flex items-center gap-1.5">
        {dateLabel && !showSummary ? <span className="max-w-[34%] shrink-0 text-xs leading-tight text-muted-foreground">{dateLabel}</span> : null}
        <div className="min-w-0 flex-1">
          <label htmlFor={`${id}-amount`} className="sr-only">{t("invoiceInlineBillAmount", { bill: label })}</label>
          <Input id={`${id}-amount`} name="amount" type="number" step="0.01" min={bill ? 0 : 0.01}
            placeholder={t("invoiceUtilityBillAmount")} value={amount} disabled={pending}
            readOnly={usingRate || fixedAmount != null} required onChange={(event) => setManualAmount(event.target.value)} />
        </div>
        <Button type="submit" size="sm" variant="outline" disabled={!canSave || pending || session?.blocked}
          aria-label={t("invoiceInlineBillSave", { bill: label })}>{t("invoiceInlineSaveShort")}</Button>
        {editAction}
      </div>
      <div className="text-xs empty:hidden min-[900px]:col-span-2" aria-live="polite">
        {usingRate && amount && units != null ? t("electricityRateCalculation", { units, amount: formatTaka(Number(amount), 2) }) : null}
        {fixedAmount != null ? <p className="text-muted-foreground">{t("utilityDefaultsLocked")}</p> : null}
        {belowPaid ? <p className="text-destructive">{t("billErrAmountBelowPaid", { amount: formatTaka(bill.paidAmount, 2) })}</p> : null}
        {usingRate && !amount ? <p className="text-destructive">{t("electricityRateNeedsReadings")}</p> : null}
        {units != null && units < 0 && !usingRate ? <p className="text-destructive">{t("electricityRateNeedsReadings")}</p> : null}
        {extraMeter && !meterLabel.trim() && (current !== "" || manualAmount !== "") ? <p className="text-muted-foreground">{t("meterNameRequired")}</p> : null}
        {feedback ? <p className="text-destructive" role="status">{feedback}</p> : null}
      </div>
    </form>
  );
}

// "+ another meter" for a shop that has a second electricity meter; most shops never open it.
export function AddMeterBill(props: Omit<Parameters<typeof InvoiceUtilityFields>[0], "type" | "extraMeter" | "bill">) {
  const t = useTranslations("Properties");
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button type="button" variant="ghost" size="sm" className="mt-1 justify-self-start" onClick={() => setOpen(true)}>
        {t("invoiceAddMeterBill")}
      </Button>
    );
  }
  return (
    <div className="mt-2 border-t pt-2">
      <InvoiceUtilityFields {...props} type="ELECTRICITY" extraMeter />
    </div>
  );
}
