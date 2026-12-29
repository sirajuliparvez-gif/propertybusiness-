"use client";

import { dhakaTodayISO } from "@/lib/dhaka-time";
import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Wallet } from "lucide-react";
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
import { PaymentWays, usePaymentWays } from "@/components/properties/payment-ways";
import { recordOwnerRentPayment } from "@/lib/actions/owner-lease";
import { formatTaka, monthLabel } from "@/lib/format";
import { REFERENCE_MAX } from "@/lib/take-money";
import { useSafeSubmit } from "@/hooks/use-safe-submit";

const WHOLE_PROPERTY = "WHOLE_PROPERTY";

type OwedMonth = { month: string; left: number };
type OwnerRentUnit = { id: string; label: string; unitTypeLabel: string; ownerRentAmount: number | null };

// Pays a market's owner for one month. Opened from the market-owner rent page and the market's own page.
export function RecordOwnerRentPaymentDialog({
  propertyId,
  marketName,
  owedMonths,
  defaultMonth,
  units = [],
  prominent = false,
  linkLabel,
}: {
  propertyId: string;
  marketName: string;
  // Months still owing, oldest first. Nothing owed: no button.
  owedMonths: OwedMonth[];
  defaultMonth?: string;
  units?: OwnerRentUnit[];
  prominent?: boolean;
  // Opens from this line of text instead of the pay button.
  linkLabel?: string;
}) {
  const t = useTranslations("Properties");
  const [open, setOpen] = useState(false);
  // Every opening starts a fresh form.
  const [opened, setOpened] = useState(0);
  // The month asked for; once that is paid, the latest one owed before it rather than a coming one.
  const startMonth = (defaultMonth ? owedMonths.findLast((m) => m.month <= defaultMonth) : null) ?? owedMonths.at(-1);

  if (!startMonth) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setOpened((n) => n + 1);
      }}
    >
      {linkLabel ? (
        <DialogTrigger
          render={<Button variant="link" className="h-auto justify-start p-0 text-left text-xs font-normal whitespace-normal text-destructive underline decoration-destructive/40 max-md:py-1.5" />}
        >
          {linkLabel}
        </DialogTrigger>
      ) : (
        <DialogTrigger render={<Button variant={prominent ? "default" : "outline"} size="sm" className={prominent ? "max-md:h-9 max-md:px-3" : undefined} />}>
          <Wallet className="size-3.5" />
          {t("ownerRentPayButton")}
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("ownerRentPayTitle", { market: marketName })}</DialogTitle>
        </DialogHeader>
        <OwnerRentForm key={opened} propertyId={propertyId} owedMonths={owedMonths} startMonth={startMonth} units={units} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function OwnerRentForm({ propertyId, owedMonths, startMonth, units, onDone }: {
  propertyId: string;
  owedMonths: OwedMonth[];
  startMonth: OwedMonth;
  units: OwnerRentUnit[];
  onDone: () => void;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const { isPending, onSubmit } = useSafeSubmit(undefined, true);
  const [unitId, setUnitId] = useState(WHOLE_PROPERTY);
  const [pickedMonth, setPickedMonth] = useState(startMonth.month);
  const [amount, setAmount] = useState(String(startMonth.left));
  const monthLabelId = useId();
  // The list can change under an open form (a month gets paid); never keep a month that is gone.
  const picked = owedMonths.find((m) => m.month === pickedMonth) ?? startMonth;
  const amountCents = Math.round(Number(amount) * 100);
  const payment = usePaymentWays(Number.isFinite(amountCents) ? amountCents : 0);

  function fillAmount(left: number, unit: string) {
    const unitRent = units.find((u) => u.id === unit)?.ownerRentAmount;
    if (unit === WHOLE_PROPERTY) setAmount(String(left));
    else setAmount(unitRent ? String(Math.min(unitRent, left)) : "");
  }

  return (
    <form
      onSubmit={onSubmit(recordOwnerRentPayment, ({ left }) => {
        // Someone else paid part of it while this form was open: show what is owed now.
        if (left != null) {
          toast.error(t("ownerPaymentTooMuch", { month: monthLabel(picked.month, locale), amount: formatTaka(left, 2) }));
          if (left > 0) setAmount(String(left));
          return;
        }
        onDone();
        toast.success(t("ownerPaymentRecordedToast"));
      })}
      className="grid gap-3 sm:grid-cols-2"
    >
      <input type="hidden" name="propertyId" value={propertyId} />
      <input type="hidden" name="billingMonth" value={picked.month} />
      <input type="hidden" name="payments" value={payment.posted} />
      <input type="hidden" name="unitId" value={unitId === WHOLE_PROPERTY ? "" : unitId} />

      <div className="sm:col-span-2">
        <p id={monthLabelId} className="mb-1.5 text-xs font-medium text-muted-foreground">{t("rentMonthFilter")}</p>
        <div className="grid max-h-44 grid-cols-3 gap-1.5 overflow-y-auto" role="radiogroup" aria-labelledby={monthLabelId}>
          {owedMonths.map((m) => (
            <Button
              key={m.month}
              type="button"
              role="radio"
              aria-checked={picked.month === m.month}
              variant={picked.month === m.month ? "default" : "outline"}
              className="h-auto min-h-11 flex-col gap-0 px-1 py-1.5 text-xs whitespace-normal"
              onClick={() => {
                setPickedMonth(m.month);
                fillAmount(m.left, unitId);
              }}
            >
              <span>{monthLabel(m.month, locale)}</span>
              <span className="font-mono tabular-nums">{formatTaka(m.left)}</span>
            </Button>
          ))}
        </div>
      </div>

      {units.length > 0 ? (
        <FormField label={t("unitOptional")} htmlFor="ownerPaymentUnit" className="sm:col-span-2">
          <Select
            value={unitId}
            onValueChange={(v) => {
              const next = v ?? WHOLE_PROPERTY;
              setUnitId(next);
              fillAmount(picked.left, next);
            }}
            items={[
              { value: WHOLE_PROPERTY, label: t("wholeProperty") },
              ...units.map((u) => ({ value: u.id, label: `${u.label} · ${u.unitTypeLabel}` })),
            ]}
          >
            <SelectTrigger id="ownerPaymentUnit" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={WHOLE_PROPERTY}>{t("wholeProperty")}</SelectItem>
              {units.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.label} · {u.unitTypeLabel}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      ) : null}

      <FormField label={t("amount")} htmlFor="ownerPaymentAmount" required className="sm:col-span-2">
        <Input
          id="ownerPaymentAmount"
          name="amount"
          type="number"
          inputMode="decimal"
          className="h-11 font-mono text-xl font-semibold tabular-nums md:text-xl"
          step="0.01"
          min="0.01"
          max={picked.left}
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </FormField>
      <FormField label={t("payrollPaymentDate")} htmlFor="ownerPaymentDate" required>
        <Input id="ownerPaymentDate" name="date" type="date" max={dhakaTodayISO()} defaultValue={dhakaTodayISO()} required />
      </FormField>

      <FormField label={t("ownerRentCarrier")} htmlFor="ownerPaymentCarrier">
        <Input id="ownerPaymentCarrier" name="carrier" maxLength={REFERENCE_MAX} autoComplete="off" placeholder={t("ownerRentCarrierPlaceholder")} />
      </FormField>

      <div className="grid gap-4 sm:col-span-2">
        <PaymentWays state={payment} onUseSum={(cents) => setAmount(String(cents / 100))} />
      </div>

      <p className="text-xs text-muted-foreground sm:col-span-2">{t("ownerRentPayHint")}</p>

      <DialogFooter className="sm:col-span-2">
        <DialogClose render={<Button type="button" variant="outline" />}>
          {t("cancel")}
        </DialogClose>
        <Button type="submit" disabled={isPending || !payment.ready}>
          {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
          {Number(amount) > 0 ? t("ownerRentPaySave", { amount: formatTaka(Number(amount)) }) : t("save")}
        </Button>
      </DialogFooter>
    </form>
  );
}
