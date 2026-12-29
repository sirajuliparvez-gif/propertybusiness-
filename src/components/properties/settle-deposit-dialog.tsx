"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Wallet } from "lucide-react";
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
import { UnpaidBillsNotice } from "@/components/properties/unpaid-bills-notice";
import { settleVacatedDeposit, type SettleDepositErrorCode } from "@/lib/actions/units";
import { formatTaka, monthLabel } from "@/lib/format";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { planMoveOutSettlement, suggestedRefund } from "@/lib/move-out-settlement";

type SettleMode = "deposit" | "leave";

const errorKeys = {
  notFound: "moveOutErrorNotFound",
  noMoveOutDate: "depositSettleErrorNoDate",
  invalidPaymentDate: "moveOutErrorPaymentDate",
  changed: "depositSettleErrorChanged",
  nothingToDo: "depositSettleErrorNothing",
} as const satisfies Record<SettleDepositErrorCode, string>;

// For a tenant who has already left but whose deposit is still held.
export function SettleDepositDialog({
  leaseId,
  propertyId,
  tenantName,
  currentDownpaymentBalance,
  dues,
}: {
  leaseId: string;
  propertyId: string;
  tenantName: string;
  currentDownpaymentBalance: number;
  // Months still owing something up to the move-out month, oldest first.
  dues: { month: string; gap: number }[];
}) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<SettleDepositErrorCode | null>(null);
  const today = dhakaTodayISO();
  const [paymentDate, setPaymentDate] = useState(today);
  const [settleMode, setSettleMode] = useState<SettleMode>("deposit");
  const [method, setMethod] = useState("CASH");
  // null = follow the suggested refund; a string = what the person typed.
  const [refundInput, setRefundInput] = useState<string | null>(null);

  const plan = planMoveOutSettlement({ dues, deposit: currentDownpaymentBalance, mode: settleMode });
  const mode: SettleMode = plan.total > 0 ? settleMode : "leave";
  const suggested = suggestedRefund(plan, mode);
  const refundValue = refundInput ?? String(suggested);
  const refundNumber = Math.max(0, Number(refundValue) || 0);
  const refund = Math.min(refundNumber, plan.depositLeft);
  const kept = Math.round((plan.depositLeft - refund) * 100) / 100;
  const nothing = plan.applied + refund <= 0;

  const methods = [
    { value: "NONE", label: t("noPaymentRecord") },
    { value: "CASH", label: t("paymentMethodCash") },
    { value: "BKASH", label: t("paymentMethodBkash") },
    { value: "NAGAD", label: t("paymentMethodNagad") },
    { value: "BANK", label: t("paymentMethodBank") },
    { value: "OTHER", label: t("paymentMethodOther") },
  ];
  const settleOptions: { value: SettleMode; label: string }[] = [
    { value: "deposit", label: t("moveOutSettleDeposit") },
    { value: "leave", label: t("moveOutSettleLeave") },
  ];

  function reset() {
    setError(null);
    setPaymentDate(dhakaTodayISO());
    setSettleMode("deposit");
    setMethod("CASH");
    setRefundInput(null);
  }

  // A submit handler rather than a form action, so the fields keep their values on an error.
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      setError(null);
      const result = await settleVacatedDeposit(formData);
      if (!result.ok) {
        setError(result.error);
        // Show the figures as they are now.
        if (result.error === "changed") router.refresh();
        return;
      }
      toast.success(t("depositSettleDone", { name: tenantName }));
      setOpen(false);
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
      <DialogTrigger render={<Button type="button" size="sm" />}>
        <Wallet className="size-3.5" />
        {t("depositSettleButton")}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("depositSettleTitle", { name: tenantName })}</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-3">
          <input type="hidden" name="leaseId" value={leaseId} />
          <input type="hidden" name="propertyId" value={propertyId} />
          <input type="hidden" name="refundMethod" value={method} />
          <input type="hidden" name="settleMode" value={mode} />
          <input type="hidden" name="expectedDues" value={plan.total} />
          <input type="hidden" name="expectedDeposit" value={currentDownpaymentBalance} />

          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-sm">
            <dt className="text-muted-foreground">{t("moveOutDueRent")}</dt>
            <dd className={`text-right font-mono font-semibold tabular-nums ${plan.total > 0 ? "text-destructive" : "text-success"}`}>
              {plan.total > 0 ? `${formatTaka(plan.total)} · ${t("moveOutDueMonths", { count: dues.length })}` : t("leftNoDue")}
            </dd>
            <dt className="text-muted-foreground">{t("moveOutDeposit")}</dt>
            <dd className="text-right font-mono font-semibold tabular-nums">{formatTaka(currentDownpaymentBalance)}</dd>
          </dl>

          {plan.total > 0 ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{t("moveOutSettleTitle")}</legend>
              <div className="grid grid-cols-2 gap-1.5" role="radiogroup">
                {settleOptions.map((option) => (
                  <Button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={settleMode === option.value}
                    variant={settleMode === option.value ? "default" : "outline"}
                    size="sm"
                    className="h-auto min-h-8 whitespace-normal px-2 py-1.5 text-xs"
                    onClick={() => {
                      setSettleMode(option.value);
                      setRefundInput(null);
                    }}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
              {mode === "deposit" ? (
                <ul className="flex flex-col gap-0.5 rounded-lg bg-muted/40 px-3 py-2 text-xs">
                  {plan.allocations.map((row) => (
                    <li key={row.month} className="flex justify-between gap-3">
                      <span>{monthLabel(row.month, locale)}</span>
                      <span className="font-mono tabular-nums">{formatTaka(row.amount)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="text-xs text-muted-foreground">
                {mode === "leave"
                  ? t("depositSettleLeaveNote")
                  : plan.stillDue > 0
                    ? t("moveOutSettleDepositShort", { amount: formatTaka(plan.applied), left: formatTaka(plan.stillDue) })
                    : t("moveOutSettleDepositNote", { amount: formatTaka(plan.applied) })}
              </p>
            </fieldset>
          ) : null}

          <UnpaidBillsNotice leaseIds={[leaseId]} left />

          {plan.depositLeft > 0 ? (
            <FormField label={t("refundAmount")} htmlFor={`settleRefund-${leaseId}`}>
              <Input
                id={`settleRefund-${leaseId}`}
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
          {mode === "leave" && plan.total > 0 && refundNumber > suggested ? (
            <p role="alert" className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
              {t("refundWithDuesWarning", { amount: formatTaka(plan.total) })}
            </p>
          ) : null}

          {refund > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={t("paymentMethod")} htmlFor={`settleMethod-${leaseId}`}>
                <Select value={method} onValueChange={(v) => setMethod(v ?? "NONE")} items={methods}>
                  <SelectTrigger id={`settleMethod-${leaseId}`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {methods.map((option) => (
                      <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label={t("moveOutPaymentDate")} htmlFor={`settleDate-${leaseId}`} required>
                <Input
                  id={`settleDate-${leaseId}`}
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

          <p className="rounded-lg border px-3 py-2 text-sm font-medium">
            {t("depositSettleSummary", { cut: formatTaka(plan.applied), refund: formatTaka(refund), kept: formatTaka(kept) })}
          </p>

          {error ? <p role="alert" className="text-sm text-destructive">{t(errorKeys[error])}</p> : null}

          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={isPending} />}>
              {t("cancel")}
            </DialogClose>
            <Button type="submit" disabled={isPending || nothing}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <Wallet className="size-3.5" />}
              {t("depositSettleConfirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
