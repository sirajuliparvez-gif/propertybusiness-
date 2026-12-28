"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertTriangle, ArrowRightLeft, Loader2 } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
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
import { FormField } from "@/components/properties/form-field";
import { moveOutErrorKey } from "@/components/properties/move-out-error";
import { listVacantUnits, shiftTenant, type ShiftTenantResult, type VacantUnitChoice } from "@/lib/actions/units";
import { dhakaISO, dhakaTodayISO } from "@/lib/dhaka-time";
import { formatTaka, monthLabel } from "@/lib/format";
import { isISODate, lastRentMonth } from "@/lib/move-out-date";
import { duesUpTo, planMoveOutSettlement, type MoveOutSettleMode } from "@/lib/move-out-settlement";
import { nextMonthStartISO } from "@/lib/tenant-match";
import { cn } from "@/lib/utils";

type ShiftFailure = Exclude<ShiftTenantResult, { ok: true }>;

// Moves a tenant to another (empty) shop in one form: the old shop is closed with its dues
// settled as chosen, and the deposit is either carried to the new shop or refunded.
export function ShiftTenantDialog({
  leaseId,
  propertyId,
  tenantName,
  currentDownpaymentBalance,
  dues,
  startDate,
}: {
  leaseId: string;
  propertyId: string;
  tenantName: string;
  currentDownpaymentBalance: number;
  dues: { month: string; gap: number }[];
  startDate: Date | string;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [choices, setChoices] = useState<VacantUnitChoice[] | null>(null);
  const [search, setSearch] = useState("");
  const [unitId, setUnitId] = useState("");
  const today = dhakaTodayISO();
  const [moveOutDate, setMoveOutDate] = useState(today);
  const [startInput, setStartInput] = useState<string | null>(null);
  const [rent, setRent] = useState("");
  const [extraDeposit, setExtraDeposit] = useState("");
  const [depositChoice, setDepositChoice] = useState<"carry" | "refund">("carry");
  const [settleMode, setSettleMode] = useState<MoveOutSettleMode>("leave");
  const [method, setMethod] = useState("CASH");
  const [paymentDate, setPaymentDate] = useState(today);
  const [failure, setFailure] = useState<ShiftFailure | null>(null);
  const [lastForm, setLastForm] = useState<FormData | null>(null);

  const lastMonth = isISODate(moveOutDate) ? lastRentMonth(moveOutDate) : today.slice(0, 7);
  const startValue = startInput ?? (isISODate(moveOutDate) ? nextMonthStartISO(moveOutDate) : "");
  const owed = duesUpTo(dues, lastMonth);
  const plan = planMoveOutSettlement({ dues: owed, deposit: currentDownpaymentBalance, mode: settleMode });
  const carried = depositChoice === "carry" ? plan.depositLeft : 0;
  const extra = Number(extraDeposit) || 0;
  const movesMoney = (settleMode === "cash" && plan.applied > 0) || (depositChoice === "refund" && plan.depositLeft > 0) || extra > 0;

  const units = (choices ?? []).flatMap((property) =>
    property.units.map((unit) => ({ ...unit, propertyName: property.propertyName, text: `${property.propertyName} · ${unit.label}${unit.rent == null ? "" : ` · ${formatTaka(unit.rent)}`}` }))
  );
  const needle = search.trim().normalize("NFC").toLowerCase();
  const shown = needle ? units.filter((unit) => unit.text.normalize("NFC").toLowerCase().includes(needle) || unit.id === unitId) : units;
  const chosen = units.find((unit) => unit.id === unitId);

  const methods = [
    { value: "NONE", label: t("noPaymentRecord") },
    { value: "CASH", label: t("paymentMethodCash") },
    { value: "BKASH", label: t("paymentMethodBkash") },
    { value: "NAGAD", label: t("paymentMethodNagad") },
    { value: "BANK", label: t("paymentMethodBank") },
    { value: "OTHER", label: t("paymentMethodOther") },
  ];

  function reset() {
    const now = dhakaTodayISO();
    setChoices(null);
    setSearch("");
    setUnitId("");
    setMoveOutDate(now);
    setStartInput(null);
    setRent("");
    setExtraDeposit("");
    setDepositChoice("carry");
    setSettleMode("leave");
    setMethod("CASH");
    setPaymentDate(now);
    setFailure(null);
    setLastForm(null);
    listVacantUnits().then(setChoices, () => setChoices([]));
  }

  function send(formData: FormData) {
    setFailure(null);
    setLastForm(formData);
    startTransition(async () => {
      const result = await shiftTenant(formData);
      if (!result.ok) {
        setFailure(result);
        return;
      }
      toast.success(t("shiftDone", { name: tenantName, unit: chosen ? `${chosen.propertyName} · ${chosen.label}` : "" }));
      setOpen(false);
      router.push(`/tenants/${result.newLeaseId}`);
      router.refresh();
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    send(new FormData(event.currentTarget));
  }

  function errorText(value: ShiftFailure) {
    switch (value.error) {
      case "overlapUnit":
        return t("addTenantOverlapUnit", { tenant: value.tenantName, month: monthLabel(value.month, locale) });
      case "unitTaken":
        return t("shiftErrUnitTaken");
      case "startBeforeMoveOut":
        return t("shiftErrStart");
      case "invalidAmount":
        return t("shiftErrAmount");
      case "missingFields":
        return t("shiftErrMissing");
      default:
        return t(moveOutErrorKey(value.error));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset();
      }}
    >
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>
        <ArrowRightLeft className="size-3.5" />
        {t("shiftButton")}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("shiftTitle", { name: tenantName })}</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} onChange={() => setFailure(null)} className="flex flex-col gap-3">
          <input type="hidden" name="leaseId" value={leaseId} />
          <input type="hidden" name="propertyId" value={propertyId} />
          <input type="hidden" name="newUnitId" value={unitId} />
          <input type="hidden" name="refundMethod" value={method} />
          <input type="hidden" name="settleMode" value={plan.total > 0 ? settleMode : "leave"} />
          <input type="hidden" name="expectedDues" value={plan.total} />
          <input type="hidden" name="depositChoice" value={depositChoice} />
          {movesMoney ? null : <input type="hidden" name="paymentDate" value={today} />}

          <FormField label={t("shiftNewUnit")} htmlFor={`shiftUnit-${leaseId}`} required>
            {choices === null ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                {t("shiftLoading")}
              </p>
            ) : units.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("shiftNoVacant")}</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {units.length > 8 ? (
                  <Input
                    value={search}
                    placeholder={t("shiftSearchUnit")}
                    onChange={(event) => setSearch(event.target.value)}
                    aria-label={t("shiftSearchUnit")}
                  />
                ) : null}
                <Select
                  value={unitId}
                  onValueChange={(value) => {
                    const next = units.find((unit) => unit.id === value);
                    setUnitId(value ?? "");
                    setFailure(null);
                    setRent(next?.rent == null ? "" : String(next.rent));
                  }}
                  items={shown.map((unit) => ({ value: unit.id, label: unit.text }))}
                >
                  <SelectTrigger id={`shiftUnit-${leaseId}`} className="w-full">
                    <SelectValue placeholder={t("selectUnit")} />
                  </SelectTrigger>
                  <SelectContent>
                    {shown.map((unit) => (
                      <SelectItem key={unit.id} value={unit.id}>{unit.text}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </FormField>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={t("shiftLastDay")} htmlFor={`shiftLastDay-${leaseId}`} required>
              <Input
                id={`shiftLastDay-${leaseId}`}
                name="moveOutDate"
                type="date"
                required
                value={moveOutDate}
                min={dhakaISO(startDate)}
                max={today}
                onChange={(event) => setMoveOutDate(event.target.value)}
              />
            </FormField>
            <FormField label={t("shiftStartDate")} htmlFor={`shiftStart-${leaseId}`} required>
              <Input
                id={`shiftStart-${leaseId}`}
                name="startDate"
                type="date"
                required
                value={startValue}
                onChange={(event) => setStartInput(event.target.value)}
              />
            </FormField>
          </div>
          {isISODate(moveOutDate) ? (
            <p className="-mt-1 text-xs text-muted-foreground">
              {t("moveOutLastMonth", { month: monthLabel(lastMonth, locale) })}
            </p>
          ) : null}

          <FormField label={t("shiftNewRent")} htmlFor={`shiftRent-${leaseId}`} required>
            <Input
              id={`shiftRent-${leaseId}`}
              name="monthlyRentAmount"
              type="number"
              step="any"
              min={0}
              required
              value={rent}
              onChange={(event) => setRent(event.target.value)}
            />
            {chosen ? (
              <p className="mt-1 text-xs text-muted-foreground">
                {t(chosen.rent == null ? "shiftRentNone" : chosen.rentFromLast ? "shiftRentFromLast" : "shiftRentFromShop")}
              </p>
            ) : null}
          </FormField>

          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-sm">
            <dt className="text-muted-foreground">{t("moveOutDueRent")}</dt>
            <dd className={cn("text-right font-mono font-semibold tabular-nums", plan.total > 0 ? "text-destructive" : "text-success")}>
              {plan.total > 0 ? `${formatTaka(plan.total)} · ${t("moveOutDueMonths", { count: owed.length })}` : t("leftNoDue")}
            </dd>
            <dt className="text-muted-foreground">{t("moveOutDeposit")}</dt>
            <dd className="text-right font-mono font-semibold tabular-nums">{formatTaka(currentDownpaymentBalance)}</dd>
          </dl>

          {plan.total > 0 ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{t("moveOutSettleTitle")}</legend>
              <div className="grid grid-cols-3 gap-1.5" role="radiogroup">
                {(["leave", "deposit", "cash"] as const).map((mode) => (
                  <Button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={settleMode === mode}
                    variant={settleMode === mode ? "default" : "outline"}
                    size="sm"
                    disabled={mode === "deposit" && currentDownpaymentBalance <= 0}
                    className="h-auto min-h-8 whitespace-normal px-2 py-1.5 text-xs"
                    onClick={() => setSettleMode(mode)}
                  >
                    {t(mode === "leave" ? "moveOutSettleLeave" : mode === "deposit" ? "moveOutSettleDeposit" : "moveOutSettleCash")}
                  </Button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {settleMode === "leave"
                  ? t("moveOutSettleLeaveNote")
                  : settleMode === "deposit"
                    ? plan.stillDue > 0
                      ? t("moveOutSettleDepositShort", { amount: formatTaka(plan.applied), left: formatTaka(plan.stillDue) })
                      : t("moveOutSettleDepositNote", { amount: formatTaka(plan.applied) })
                    : t("moveOutSettleCashNote", { amount: formatTaka(plan.applied) })}
              </p>
            </fieldset>
          ) : null}

          {plan.depositLeft > 0 ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{t("shiftDepositChoice", { amount: formatTaka(plan.depositLeft) })}</legend>
              <div className="grid grid-cols-2 gap-1.5" role="radiogroup">
                {(["carry", "refund"] as const).map((choice) => (
                  <Button
                    key={choice}
                    type="button"
                    role="radio"
                    aria-checked={depositChoice === choice}
                    variant={depositChoice === choice ? "default" : "outline"}
                    size="sm"
                    className="h-auto min-h-8 whitespace-normal px-2 py-1.5 text-xs"
                    onClick={() => setDepositChoice(choice)}
                  >
                    {t(choice === "carry" ? "shiftCarry" : "shiftRefund")}
                  </Button>
                ))}
              </div>
              {depositChoice === "carry" ? <p className="text-xs text-muted-foreground">{t("shiftCarryNote")}</p> : null}
              {depositChoice === "refund" && settleMode === "leave" && plan.total > 0 ? (
                <p role="alert" className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
                  {t("refundWithDuesWarning", { amount: formatTaka(plan.total) })}
                </p>
              ) : null}
            </fieldset>
          ) : null}

          <FormField label={t("shiftExtraDeposit")} htmlFor={`shiftExtra-${leaseId}`}>
            <Input
              id={`shiftExtra-${leaseId}`}
              name="extraDeposit"
              type="number"
              step="any"
              min={0}
              value={extraDeposit}
              onChange={(event) => setExtraDeposit(event.target.value)}
            />
          </FormField>
          <p className="-mt-1 text-sm font-medium">{t("shiftTotalDeposit", { amount: formatTaka(carried + extra) })}</p>

          {movesMoney ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={t("paymentMethod")} htmlFor={`shiftMethod-${leaseId}`}>
                <Select value={method} onValueChange={(v) => setMethod(v ?? "NONE")} items={methods}>
                  <SelectTrigger id={`shiftMethod-${leaseId}`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {methods.map((option) => (
                      <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label={t("moveOutPaymentDate")} htmlFor={`shiftPaymentDate-${leaseId}`} required>
                <Input
                  id={`shiftPaymentDate-${leaseId}`}
                  name="paymentDate"
                  type="date"
                  required
                  value={paymentDate}
                  max={today}
                  onChange={(event) => setPaymentDate(event.target.value)}
                />
              </FormField>
            </div>
          ) : null}

          {failure ? (
            <div role="alert" className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
              <p className="flex gap-2 font-medium text-amber-800 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                {errorText(failure)}
              </p>
              {failure.error === "overlapUnit" && lastForm ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isPending}
                  className="self-start"
                  onClick={() => {
                    const next = new FormData();
                    for (const [key, value] of lastForm.entries()) next.append(key, value);
                    next.set("confirmOverlap", "1");
                    send(next);
                  }}
                >
                  {t("addTenantOverlapConfirm")}
                </Button>
              ) : null}
            </div>
          ) : null}

          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={isPending} />}>
              {t("cancel")}
            </DialogClose>
            <Button type="submit" disabled={isPending || !unitId || !rent}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <ArrowRightLeft className="size-3.5" />}
              {t("shiftConfirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
