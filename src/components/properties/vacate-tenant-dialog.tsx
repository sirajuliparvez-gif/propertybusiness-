"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, Loader2, UserMinus } from "lucide-react";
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
import { vacateTenantLease, type VacateLeaseErrorCode } from "@/lib/actions/units";
import { formatTaka, monthLabel } from "@/lib/format";
import { dhakaISO, dhakaTodayISO } from "@/lib/dhaka-time";
import { isISODate, lastRentMonth } from "@/lib/move-out-date";
import { duesUpTo, planMoveOutSettlement, type MoveOutSettleMode } from "@/lib/move-out-settlement";
import { moveOutErrorKey } from "@/components/properties/move-out-error";
import { cn } from "@/lib/utils";

// The one "tenant has left" dialog, used by the tenant lists, the tenant page and the unit
// dialog: it shows what is still owed and the deposit held, settles the dues if asked, and
// works out the refund before anything is changed.
export function VacateTenantDialog({
  leaseId,
  propertyId,
  tenantName,
  unitLabel,
  currentDownpaymentBalance,
  dues,
  startDate,
  returnTo,
  iconOnly = false,
}: {
  leaseId: string;
  propertyId: string;
  tenantName: string;
  unitLabel: string;
  currentDownpaymentBalance: number;
  // Months still owing something as of today, oldest first.
  dues: { month: string; gap: number }[];
  // Lease start, so the date picker can't go before it (the server checks it too).
  startDate?: Date | string;
  returnTo?: string;
  iconOnly?: boolean;
}) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<VacateLeaseErrorCode | null>(null);
  const today = dhakaTodayISO();
  const [moveOutDate, setMoveOutDate] = useState(today);
  const [paymentDate, setPaymentDate] = useState(today);
  const [settleMode, setSettleMode] = useState<MoveOutSettleMode>("leave");
  const [method, setMethod] = useState("CASH");
  // null = follow the suggested refund; a string = what the person typed.
  const [refundInput, setRefundInput] = useState<string | null>(null);

  const lastMonth = isISODate(moveOutDate) ? lastRentMonth(moveOutDate) : today.slice(0, 7);
  const owed = duesUpTo(dues, lastMonth);
  const plan = planMoveOutSettlement({ dues: owed, deposit: currentDownpaymentBalance, mode: settleMode });
  // Rent left owing is held back from the suggested refund; the person can still change it.
  const suggestedRefund = settleMode === "leave" ? Math.max(0, Math.round((plan.depositLeft - plan.total) * 100) / 100) : plan.depositLeft;
  const refundValue = refundInput ?? String(suggestedRefund);
  const refundNumber = Number(refundValue) || 0;
  const movesMoney = plan.applied > 0 && settleMode === "cash" || refundNumber > 0;

  const methods = [
    { value: "NONE", label: t("noPaymentRecord") },
    { value: "CASH", label: t("paymentMethodCash") },
    { value: "BKASH", label: t("paymentMethodBkash") },
    { value: "NAGAD", label: t("paymentMethodNagad") },
    { value: "BANK", label: t("paymentMethodBank") },
    { value: "OTHER", label: t("paymentMethodOther") },
  ];
  const settleOptions: { value: MoveOutSettleMode; label: string }[] = [
    { value: "leave", label: t("moveOutSettleLeave") },
    { value: "deposit", label: t("moveOutSettleDeposit") },
    { value: "cash", label: t("moveOutSettleCash") },
  ];

  function reset() {
    const now = dhakaTodayISO();
    setError(null);
    setMoveOutDate(now);
    setPaymentDate(now);
    setSettleMode("leave");
    setMethod("CASH");
    setRefundInput(null);
  }

  // A submit handler rather than a form action, so the fields keep their values on an error.
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      setError(null);
      const result = await vacateTenantLease(formData);
      if (!result.ok) {
        setError(result.error);
        if (result.error === "alreadyDone") router.refresh();
        return;
      }
      toast.success(t("moveOutDone", { name: tenantName, unit: unitLabel }), {
        // The same tenant moving to another shop, or a new tenant for this one.
        action: {
          label: t("moveOutSeatElsewhere"),
          onClick: () => router.push(`/tenants?add=tenant&tenant=${result.tenantId}&start=${result.nextStart}`),
        },
        cancel: { label: t("moveOutAddTenant"), onClick: () => router.push("/vacant-units") },
        duration: 15000,
      });
      setOpen(false);
      // Refresh either way so the row moves to the other tab even when returnTo is this page.
      if (returnTo) router.push(returnTo);
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset();
      }}
    >
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size={iconOnly ? "icon-sm" : "sm"}
            className="text-destructive hover:text-destructive"
            title={iconOnly ? t("moveOutButton") : undefined}
          />
        }
      >
        <UserMinus className="size-3.5" />
        {iconOnly ? <span className="sr-only">{t("moveOutButton")}</span> : t("moveOutButton")}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("moveOutTitle", { name: tenantName })}</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-3">
          <input type="hidden" name="leaseId" value={leaseId} />
          <input type="hidden" name="propertyId" value={propertyId} />
          <input type="hidden" name="refundMethod" value={method} />
          <input type="hidden" name="settleMode" value={plan.total > 0 ? settleMode : "leave"} />
          <input type="hidden" name="expectedDues" value={plan.total} />

          <FormField label={t("moveOutDate")} htmlFor={`vacateDate-${leaseId}`} required>
            <Input
              id={`vacateDate-${leaseId}`}
              name="moveOutDate"
              type="date"
              required
              value={moveOutDate}
              min={startDate ? dhakaISO(startDate) : undefined}
              max={today}
              onChange={(event) => setMoveOutDate(event.target.value)}
            />
          </FormField>
          {isISODate(moveOutDate) ? (
            <p className="-mt-1 text-xs text-muted-foreground">
              {t("moveOutLastMonth", { month: monthLabel(lastMonth, locale) })}
            </p>
          ) : null}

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
                {settleOptions.map((option) => {
                  const disabled = option.value === "deposit" && currentDownpaymentBalance <= 0;
                  return (
                    <Button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={settleMode === option.value}
                      variant={settleMode === option.value ? "default" : "outline"}
                      size="sm"
                      disabled={disabled}
                      className="h-auto min-h-8 whitespace-normal px-2 py-1.5 text-xs"
                      onClick={() => {
                        setSettleMode(option.value);
                        setRefundInput(null);
                      }}
                    >
                      {option.label}
                    </Button>
                  );
                })}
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
            <FormField label={t("refundAmount")} htmlFor={`vacateRefundAmount-${leaseId}`}>
              <Input
                id={`vacateRefundAmount-${leaseId}`}
                name="refundAmount"
                type="number"
                step="any"
                min={0}
                max={plan.depositLeft}
                value={refundValue}
                onChange={(event) => setRefundInput(event.target.value)}
              />
            </FormField>
          ) : null}
          {plan.depositLeft > 0 ? <p className="-mt-1 text-xs text-muted-foreground">{t("refundHint")}</p> : null}
          {settleMode === "leave" && plan.total > 0 && refundNumber > suggestedRefund ? (
            <p role="alert" className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
              {t("refundWithDuesWarning", { amount: formatTaka(plan.total) })}
            </p>
          ) : null}

          {movesMoney ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={t("paymentMethod")} htmlFor={`vacateRefundMethod-${leaseId}`}>
                <Select value={method} onValueChange={(v) => setMethod(v ?? "NONE")} items={methods}>
                  <SelectTrigger id={`vacateRefundMethod-${leaseId}`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {methods.map((option) => (
                      <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label={t("moveOutPaymentDate")} htmlFor={`vacatePaymentDate-${leaseId}`} required>
                <Input
                  id={`vacatePaymentDate-${leaseId}`}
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

          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {(["moveOutPointList", "moveOutPointUnit", "moveOutPointHistory"] as const).map((key) => (
              <li key={key} className="flex items-center gap-1.5">
                <Check className="size-3.5 text-success" />
                {t(key)}
              </li>
            ))}
          </ul>

          {error ? <p role="alert" className="text-sm text-destructive">{t(moveOutErrorKey(error))}</p> : null}

          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={isPending} />}>
              {t("cancel")}
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <UserMinus className="size-3.5" />}
              {t("moveOutConfirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
