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
import { recordOwnerRentPayment } from "@/lib/actions/owner-lease";
import { formatTaka, monthLabel } from "@/lib/format";
import { useSafeSubmit } from "@/hooks/use-safe-submit";

const WHOLE_PROPERTY = "WHOLE_PROPERTY";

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
  owedMonths: { month: string; left: number }[];
  defaultMonth?: string;
  units?: { id: string; label: string; unitTypeLabel: string; ownerRentAmount: number | null }[];
  prominent?: boolean;
  // Opens from this line of text instead of the pay button.
  linkLabel?: string;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const { isPending, onSubmit } = useSafeSubmit();
  const [method, setMethod] = useState("CASH");
  const [unitId, setUnitId] = useState(WHOLE_PROPERTY);
  const [pickedMonth, setPickedMonth] = useState("");
  const [amount, setAmount] = useState("");
  const [open, setOpen] = useState(false);
  // One number per opening of the form, so the same payment cannot be saved twice.
  const [requestId, setRequestId] = useState("");
  const monthLabelId = useId();
  const todayValue = dhakaTodayISO();
  const startMonth = owedMonths.find((m) => m.month === defaultMonth) ?? owedMonths.at(-1);
  // The list can change under an open form (a month gets paid); never keep a month that is gone.
  const picked = owedMonths.find((m) => m.month === pickedMonth) ?? startMonth;

  function fillAmount(left: number, unit: string) {
    const unitRent = units.find((u) => u.id === unit)?.ownerRentAmount;
    if (unit === WHOLE_PROPERTY) setAmount(String(left));
    else setAmount(unitRent ? String(Math.min(unitRent, left)) : "");
  }

  if (!picked || !startMonth) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setRequestId(crypto.randomUUID());
          setUnitId(WHOLE_PROPERTY);
          setPickedMonth(startMonth.month);
          fillAmount(startMonth.left, WHOLE_PROPERTY);
        }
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
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("ownerRentPayTitle", { market: marketName })}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={onSubmit(recordOwnerRentPayment, () => {
            setOpen(false);
            toast.success(t("ownerPaymentRecordedToast"));
          })}
          className="grid gap-3 sm:grid-cols-2"
        >
          <input type="hidden" name="propertyId" value={propertyId} />
          <input type="hidden" name="paymentRequestId" value={requestId} />
          <input type="hidden" name="billingMonth" value={picked.month} />
          <input type="hidden" name="method" value={method} />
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
              step="any"
              min={0}
              max={picked.left}
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </FormField>
          <FormField label={t("payrollPaymentDate")} htmlFor="ownerPaymentDate" required>
            <Input id="ownerPaymentDate" name="date" type="date" max={dhakaTodayISO()} defaultValue={todayValue} required />
          </FormField>

          <FormField label={t("paymentMethod")} htmlFor="ownerPaymentMethod">
            <Select
              value={method}
              onValueChange={(v) => setMethod(v ?? "NONE")}
              items={[
                { value: "NONE", label: t("noPaymentRecord") },
                { value: "CASH", label: t("paymentMethodCash") },
                { value: "BKASH", label: t("paymentMethodBkash") },
                { value: "NAGAD", label: t("paymentMethodNagad") },
                { value: "BANK", label: t("paymentMethodBank") },
                { value: "OTHER", label: t("paymentMethodOther") },
              ]}
            >
              <SelectTrigger id="ownerPaymentMethod" className="w-full">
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

          <p className="text-xs text-muted-foreground sm:col-span-2">{t("ownerRentPayHint")}</p>

          <DialogFooter className="sm:col-span-2">
            <DialogClose render={<Button type="button" variant="outline" />}>
              {t("cancel")}
            </DialogClose>
            <Button type="submit" disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {Number(amount) > 0 ? t("ownerRentPaySave", { amount: formatTaka(Number(amount)) }) : t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
