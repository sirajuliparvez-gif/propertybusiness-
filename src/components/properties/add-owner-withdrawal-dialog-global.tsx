"use client";

import { dhakaTodayISO } from "@/lib/dhaka-time";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { Loader2, HandCoins } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
import { recordOwnerWithdrawal } from "@/lib/actions/owner-withdrawal";
import { formatTaka } from "@/lib/format";
import { useSafeSubmit } from "@/hooks/use-safe-submit";

export function AddOwnerWithdrawalDialogGlobal({ dismissTo }: { dismissTo?: string } = {}) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const { isPending, onSubmit } = useSafeSubmit((formData) => t("ownerWithdrawalSavedToast", { amount: formatTaka(Number(formData.get("amount"))) }), true);
  const [amount, setAmount] = useState("");
  const payment = usePaymentWays(Math.round(Number(amount) * 100) || 0);
  const todayValue = dhakaTodayISO();

  return (
    <Dialog
      defaultOpen={dismissTo != null}
      onOpenChange={(open) => {
        if (open) { payment.reset(); setAmount(""); }
        if (!open && dismissTo) router.replace(dismissTo, { scroll: false });
      }}
    >
      <DialogTrigger render={<Button size="sm" variant="outline" />}>
        <HandCoins className="size-3.5" />
        {t("addOwnerWithdrawal")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("addOwnerWithdrawal")}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={onSubmit(recordOwnerWithdrawal)}
          className="grid gap-3 sm:grid-cols-2"
        >
          <input type="hidden" name="payments" value={payment.posted} />
          <input type="hidden" name="returnTo" value="/transactions" />

          <FormField label={t("withdrawalRecipient")} htmlFor="withdrawalRecipient" required className="sm:col-span-2">
            <Input id="withdrawalRecipient" name="recipientName" required placeholder={t("withdrawalRecipientPlaceholder")} />
          </FormField>

          <FormField label={t("amount")} htmlFor="withdrawalAmount" required>
            <Input id="withdrawalAmount" name="amount" type="number" inputMode="decimal" step="0.01" min="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} />
          </FormField>
          <FormField label={t("date")} htmlFor="withdrawalDate" required>
            <Input id="withdrawalDate" name="date" type="date" max={dhakaTodayISO()} defaultValue={todayValue} required />
          </FormField>

          <div className="grid gap-4 sm:col-span-2">
            <PaymentWays state={payment} onUseSum={(cents) => setAmount(String(cents / 100))} />
          </div>

          <FormField label={t("note")} htmlFor="withdrawalNotes" className="sm:col-span-2">
            <Textarea id="withdrawalNotes" name="notes" rows={2} />
          </FormField>

          <DialogFooter className="sm:col-span-2">
            <DialogClose render={<Button type="button" variant="outline" />}>
              {t("cancel")}
            </DialogClose>
            <Button type="submit" disabled={isPending || !payment.ready}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
