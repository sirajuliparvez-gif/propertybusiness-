"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { FormField } from "@/components/properties/form-field";
import { PaymentWays, usePaymentWays } from "@/components/properties/payment-ways";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { useRouter } from "@/i18n/navigation";
import { recordOfficePayment, type OfficePaymentResult } from "@/lib/actions/utility-office";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { formatTaka, monthLabel } from "@/lib/format";
import { utilityTypeLabels } from "@/lib/transaction-type-labels";
import { OFFICE_BILL_TYPES } from "@/lib/utility-office";

const SELECT = "h-10 w-full min-w-0 rounded-lg border bg-background px-2 text-sm font-medium";
const ERRORS: Record<Extract<OfficePaymentResult, { ok: false }>["error"], string> = {
  missing: "officePayErrMissing", badAmount: "moneyError_badAmount", badWays: "officePayBadWays", badDate: "moneyError_badDate", notFound: "officePayErrMissing",
};

export function OfficePaymentDialog({ month, currentMonth, places, shares, dismissTo }: {
  month: string;
  currentMonth: string;
  // The markets, with what is still in hand of this month's tenants' bill money.
  places: { id: string; name: string; inHand: number }[];
  // Our own part of this month's bills, already a cost, by "market:type".
  shares: Record<string, number>;
  // Opened by the quick action: closing it cleans the address.
  dismissTo?: string;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(dismissTo != null);
  const [place, setPlace] = useState("");
  const [type, setType] = useState("ELECTRICITY");
  const [picked, setPicked] = useState<"tenants" | "ours" | null>(null);
  const [amount, setAmount] = useState("");
  const payment = usePaymentWays(Math.round(Number(amount) * 100) || 0);
  const [billMonth, setBillMonth] = useState(month);
  const { isPending, onSubmit } = useSafeSubmit(undefined, true);
  const share = billMonth === month ? shares[`${place}:${type}`] ?? 0 : 0;
  // Water is always the company's own cost here (as on the bills themselves), so it starts there,
  // unless the bills already wrote that cost.
  const whose = picked ?? (type === "WATER" && share === 0 ? "ours" : "tenants");
  const inHand = billMonth === month ? places.find((row) => row.id === place)?.inHand ?? 0 : 0;

  function change(next: boolean) {
    setOpen(next);
    if (next) {
      setPlace("");
      setType("ELECTRICITY");
      setPicked(null);
      setAmount("");
      payment.reset();
      setBillMonth(month);
    } else if (dismissTo) router.replace(dismissTo, { scroll: false });
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger render={<Button />}><Plus className="size-4" />{t("officePayAdd")}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("officePayAdd")}</DialogTitle>
          <DialogDescription>{t("officePayHint")}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={onSubmit(recordOfficePayment, (result) => {
          if (!result.ok) { toast.error(t(ERRORS[result.error])); return; }
          toast.success(t("officePaySaved"));
          change(false);
        })}>
          <input type="hidden" name="payments" value={payment.posted} />
          <FormField label={t("officePayPlace")} htmlFor="office-pay-place" required>
            <select id="office-pay-place" name="place" required value={place} onChange={(event) => { setPlace(event.target.value); setPicked(null); }} className={SELECT}>
              <option value="">{t("expenseChooseMarket")}</option>
              {places.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
              <option value="COMPANY">{t("officePayOwnOffice")}</option>
            </select>
          </FormField>
          <FormField label={t("utilityType")} htmlFor="office-pay-type" required>
            <select id="office-pay-type" name="type" required value={type} onChange={(event) => { setType(event.target.value); setPicked(null); }} className={SELECT}>
              {OFFICE_BILL_TYPES.map((value) => <option key={value} value={value}>{t(utilityTypeLabels[value])}</option>)}
            </select>
          </FormField>
          <FormField label={t("officePayMonth")} htmlFor="office-pay-month" required>
            <Input id="office-pay-month" name="month" type="month" max={currentMonth} required value={billMonth} onChange={(event) => setBillMonth(event.target.value)} />
          </FormField>
          <FormField label={t("date")} htmlFor="office-pay-date" required>
            <Input id="office-pay-date" name="date" type="date" max={dhakaTodayISO()} defaultValue={dhakaTodayISO()} required />
          </FormField>
          <FormField label={t("amount")} htmlFor="office-pay-amount" required className="sm:col-span-2"
            hint={inHand > 0 ? t("officePayInHandHint", { month: monthLabel(billMonth, locale), amount: formatTaka(inHand) }) : undefined}>
            <Input id="office-pay-amount" name="amount" type="number" inputMode="decimal" step="0.01" min="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} className="h-12 text-xl font-semibold tabular-nums md:text-xl" />
          </FormField>
          {place === "COMPANY" ? null : (
            <fieldset className="grid min-w-0 gap-2 sm:col-span-2">
              <legend className="mb-1.5 text-sm font-semibold">{t("officePayWhose")}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {(["tenants", "ours"] as const).map((value) => (
                  <label key={value} className="grid min-h-14 cursor-pointer content-center rounded-lg border bg-background px-3 py-2 transition-colors hover:bg-muted has-checked:border-primary has-checked:bg-primary/5 has-checked:ring-1 has-checked:ring-primary has-focus-visible:ring-2 has-focus-visible:ring-ring">
                    <input type="radio" name="whose" value={value} checked={whose === value} onChange={() => setPicked(value)} className="sr-only" />
                    <span className="text-sm font-semibold">{t(`officePayWhose_${value}`)}</span>
                    <span className="text-xs text-muted-foreground">{t(`officePayWhose_${value}Hint`)}</span>
                  </label>
                ))}
              </div>
              {share > 0 ? <p className="text-xs text-muted-foreground">{t("officePayShareHint", { amount: formatTaka(share, 2) })}</p> : null}
            </fieldset>
          )}
          <div className="grid gap-4 sm:col-span-2">
            <PaymentWays state={payment} onUseSum={(cents) => setAmount(String(cents / 100))} />
          </div>
          <FormField label={t("officePayNote")} htmlFor="office-pay-notes" className="sm:col-span-2">
            <Input id="office-pay-notes" name="notes" maxLength={200} autoComplete="off" placeholder={t("officePayNotePlaceholder")} />
          </FormField>
          <Button type="submit" size="lg" className="sm:col-span-2" disabled={isPending || !payment.ready}>
            {isPending ? <Loader2 className="size-4 animate-spin" /> : null}{t("save")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
