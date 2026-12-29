"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, Loader2, UserMinus } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FormField } from "@/components/properties/form-field";
import { UnpaidBillsNotice } from "@/components/properties/unpaid-bills-notice";
import { listMoveOutAllLeases, vacateAllTenantLeases, type VacateAllErrorCode } from "@/lib/actions/units";
import { formatTaka, monthLabel } from "@/lib/format";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { isISODate, lastRentMonth } from "@/lib/move-out-date";
import { duesUpTo, planMoveOutSettlement, suggestedRefund, type MoveOutSettleMode } from "@/lib/move-out-settlement";
import { moveOutErrorKey } from "@/components/properties/move-out-error";
import { cn } from "@/lib/utils";

type LeaseRow = Awaited<ReturnType<typeof listMoveOutAllLeases>>[number];
type RowChoice = { settleMode: MoveOutSettleMode; refundInput: string | null };

// One tenant leaving every unit they rent in this market at once. Each unit keeps its own dues,
// deposit and refund, exactly as the single "Moved out" form works them out; the server empties
// all of them together or none.
export function MoveOutAllDialog({
  tenantId,
  propertyId,
  tenantName,
  unitCount,
}: {
  tenantId: string;
  propertyId: string;
  tenantName: string;
  unitCount: number;
}) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [loading, setLoading] = useState(false);
  const [leases, setLeases] = useState<LeaseRow[]>([]);
  const [choices, setChoices] = useState<Record<string, RowChoice>>({});
  const [error, setError] = useState<{ code: VacateAllErrorCode | "load"; unit?: string } | null>(null);
  const today = dhakaTodayISO();
  const [moveOutDate, setMoveOutDate] = useState(today);
  const [paymentDate, setPaymentDate] = useState(today);
  const [method, setMethod] = useState("CASH");

  const lastMonth = isISODate(moveOutDate) ? lastRentMonth(moveOutDate) : today.slice(0, 7);
  const rows = leases.map((lease) => {
    const choice = choices[lease.leaseId] ?? { settleMode: "leave" as const, refundInput: null };
    const owed = duesUpTo(lease.dues, lastMonth);
    const plan = planMoveOutSettlement({ dues: owed, deposit: lease.deposit, mode: choice.settleMode });
    const suggested = suggestedRefund(plan, choice.settleMode);
    const refundValue = choice.refundInput ?? String(suggested);
    return { lease, choice, owed, plan, suggested, refundValue, refundNumber: Number(refundValue) || 0 };
  });
  const totalDue = rows.reduce((sum, row) => sum + row.plan.total, 0);
  const totalDeposit = rows.reduce((sum, row) => sum + row.lease.deposit, 0);
  const totalRefund = rows.reduce((sum, row) => sum + Math.min(row.refundNumber, row.plan.depositLeft), 0);
  const movesMoney = rows.some((row) => (row.plan.applied > 0 && row.choice.settleMode === "cash") || row.refundNumber > 0);
  // The earliest day every unit allows: no unit can be left before its own start.
  const minDate = leases.reduce<string | undefined>((latest, lease) => (!latest || lease.startISO > latest ? lease.startISO : latest), undefined);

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

  function setChoice(leaseId: string, next: Partial<RowChoice>) {
    setChoices((current) => ({
      ...current,
      [leaseId]: { ...(current[leaseId] ?? { settleMode: "leave", refundInput: null }), ...next },
    }));
  }

  // `fresh`: opening the form starts over; reloading after a refusal keeps what was typed.
  async function load(fresh: boolean) {
    if (fresh) {
      const now = dhakaTodayISO();
      setError(null);
      setMoveOutDate(now);
      setPaymentDate(now);
      setMethod("CASH");
      setChoices({});
    }
    setLoading(true);
    try {
      const next = await listMoveOutAllLeases(tenantId, propertyId);
      // A unit that is no longer listed drops its choices.
      setChoices((current) => Object.fromEntries(Object.entries(current).filter(([id]) => next.some((lease) => lease.leaseId === id))));
      setLeases(next);
    } catch {
      setError({ code: "load" });
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      setError(null);
      const result = await vacateAllTenantLeases(formData);
      if (!result.ok) {
        setError({ code: result.error, unit: result.unitLabel });
        if (result.error === "unitsChanged" || result.error === "alreadyDone") await load(false);
        return;
      }
      toast.success(t("moveOutAllDone", { name: tenantName, count: result.count }), {
        action: {
          label: t("moveOutSeatElsewhere"),
          onClick: () => router.push(`/tenants?add=tenant&tenant=${result.tenantId}&start=${result.nextStart}`),
        },
        duration: 15000,
      });
      setOpen(false);
      router.push("/tenants");
      router.refresh();
    });
  }

  const errorText = !error
    ? null
    : error.code === "load"
      ? t("moveOutAllLoadFailed")
      : error.code === "unitsChanged"
        ? t("moveOutAllUnitsChanged")
        : `${error.unit ? `${t("moveOutAllUnitPrefix", { unit: error.unit })} ` : ""}${t(moveOutErrorKey(error.code))}`;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void load(true);
      }}
    >
      <DialogTrigger
        render={<Button type="button" variant="outline" size="sm" className="text-destructive hover:text-destructive" />}
      >
        <UserMinus className="size-3.5" />
        {t("moveOutAllButton", { count: unitCount })}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("moveOutAllTitle", { name: tenantName })}</DialogTitle>
          <DialogDescription>{t("moveOutAllHint")}</DialogDescription>
        </DialogHeader>

        {loading ? (
          <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t("mergeTenantLoading")}
          </p>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col gap-3">
            <input type="hidden" name="tenantId" value={tenantId} />
            <input type="hidden" name="propertyId" value={propertyId} />
            <input type="hidden" name="refundMethod" value={method} />

            <FormField label={t("moveOutDate")} htmlFor={`moveOutAllDate-${tenantId}`} required>
              <Input
                id={`moveOutAllDate-${tenantId}`}
                name="moveOutDate"
                type="date"
                required
                value={moveOutDate}
                min={minDate}
                max={today}
                onChange={(event) => setMoveOutDate(event.target.value)}
              />
            </FormField>
            {isISODate(moveOutDate) ? (
              <p className="-mt-1 text-xs text-muted-foreground">
                {t("moveOutLastMonth", { month: monthLabel(lastMonth, locale) })}
              </p>
            ) : null}

            {leases.length > 0 ? <UnpaidBillsNotice leaseIds={leases.map((lease) => lease.leaseId)} /> : null}

            {rows.map(({ lease, choice, owed, plan, refundValue, refundNumber, suggested }) => (
              <fieldset key={lease.leaseId} className="flex flex-col gap-2 rounded-lg border p-3">
                <input type="hidden" name="leaseId" value={lease.leaseId} />
                <input type="hidden" name={`settleMode:${lease.leaseId}`} value={plan.total > 0 ? choice.settleMode : "leave"} />
                <input type="hidden" name={`expectedDues:${lease.leaseId}`} value={plan.total} />
                <legend className="px-1 text-sm font-semibold">{t("moveOutAllUnit", { unit: lease.unitLabel })}</legend>

                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                  <dt className="text-muted-foreground">{t("moveOutDueRent")}</dt>
                  <dd className={cn("text-right font-mono font-semibold tabular-nums", plan.total > 0 ? "text-destructive" : "text-success")}>
                    {plan.total > 0 ? `${formatTaka(plan.total)} · ${t("moveOutDueMonths", { count: owed.length })}` : t("leftNoDue")}
                  </dd>
                  <dt className="text-muted-foreground">{t("moveOutDeposit")}</dt>
                  <dd className="text-right font-mono font-semibold tabular-nums">{formatTaka(lease.deposit)}</dd>
                </dl>

                {plan.total > 0 ? (
                  <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={t("moveOutSettleTitle")}>
                    {settleOptions.map((option) => (
                      <Button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={choice.settleMode === option.value}
                        variant={choice.settleMode === option.value ? "default" : "outline"}
                        size="sm"
                        disabled={option.value === "deposit" && lease.deposit <= 0}
                        className="h-auto min-h-8 whitespace-normal px-2 py-1.5 text-xs"
                        onClick={() => setChoice(lease.leaseId, { settleMode: option.value, refundInput: null })}
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>
                ) : null}
                {plan.total > 0 && choice.settleMode === "deposit" && plan.stillDue > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t("moveOutSettleDepositShort", { amount: formatTaka(plan.applied), left: formatTaka(plan.stillDue) })}
                  </p>
                ) : null}

                {plan.depositLeft > 0 ? (
                  <FormField label={t("refundAmount")} htmlFor={`moveOutAllRefund-${lease.leaseId}`}>
                    <Input
                      id={`moveOutAllRefund-${lease.leaseId}`}
                      name={`refundAmount:${lease.leaseId}`}
                      type="number"
                      step="any"
                      min={0}
                      max={plan.depositLeft}
                      value={refundValue}
                      onChange={(event) => setChoice(lease.leaseId, { refundInput: event.target.value })}
                    />
                  </FormField>
                ) : null}
                {choice.settleMode === "leave" && plan.total > 0 && refundNumber > suggested ? (
                  <p role="alert" className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
                    {t("refundWithDuesWarning", { amount: formatTaka(plan.total) })}
                  </p>
                ) : null}
              </fieldset>
            ))}

            {rows.length > 1 ? (
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg bg-muted/40 px-3 py-2 text-sm">
                <dt className="font-medium">{t("moveOutAllTotalDue")}</dt>
                <dd className="text-right font-mono font-semibold tabular-nums">{formatTaka(totalDue)}</dd>
                <dt className="font-medium">{t("moveOutAllTotalDeposit")}</dt>
                <dd className="text-right font-mono font-semibold tabular-nums">{formatTaka(totalDeposit)}</dd>
                <dt className="font-medium">{t("moveOutAllTotalRefund")}</dt>
                <dd className="text-right font-mono font-semibold tabular-nums">{formatTaka(totalRefund)}</dd>
              </dl>
            ) : null}

            {movesMoney ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label={t("paymentMethod")} htmlFor={`moveOutAllMethod-${tenantId}`}>
                  <Select value={method} onValueChange={(v) => setMethod(v ?? "NONE")} items={methods}>
                    <SelectTrigger id={`moveOutAllMethod-${tenantId}`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {methods.map((option) => (
                        <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
                <FormField label={t("moveOutPaymentDate")} htmlFor={`moveOutAllPaymentDate-${tenantId}`} required>
                  <Input
                    id={`moveOutAllPaymentDate-${tenantId}`}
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
              {(["moveOutAllPointAll", "moveOutPointList", "moveOutPointHistory"] as const).map((key) => (
                <li key={key} className="flex items-center gap-1.5">
                  <Check className="size-3.5 text-success" />
                  {t(key)}
                </li>
              ))}
            </ul>

            {errorText ? <p role="alert" className="text-sm text-destructive">{errorText}</p> : null}

            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" disabled={isPending} />}>
                {t("cancel")}
              </DialogClose>
              <Button type="submit" variant="destructive" disabled={isPending || rows.length === 0}>
                {isPending ? <Loader2 className="size-4 animate-spin" /> : <UserMinus className="size-3.5" />}
                {t("moveOutAllConfirm", { count: rows.length })}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
