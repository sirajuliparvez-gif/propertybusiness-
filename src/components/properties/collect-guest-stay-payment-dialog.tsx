"use client";

import { dhakaTodayISO } from "@/lib/dhaka-time";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Loader2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { recordGuestStayPayment } from "@/lib/actions/guest-stays";
import { formatTaka } from "@/lib/format";
import { useSafeSubmit } from "@/hooks/use-safe-submit";

export function CollectGuestStayPaymentDialog({
  guestStayId,
  propertyId,
  remaining,
  returnTo,
  iconOnly = false,
}: {
  guestStayId: string;
  propertyId: string;
  // What the booking still owes: never more than this is taken.
  remaining: number;
  returnTo?: string;
  iconOnly?: boolean;
}) {
  const t = useTranslations("Properties");
  const { isPending, onSubmit } = useSafeSubmit((formData) => t("guestPaymentSavedToast", { amount: formatTaka(Number(formData.get("amount"))) }), true);
  const router = useRouter();
  const [amount, setAmount] = useState(String(remaining || ""));
  const payment = usePaymentWays(Math.round(Number(amount) * 100) || 0);
  const over = Number(amount) > remaining;
  const todayValue = dhakaTodayISO();

  return (
    <Dialog onOpenChange={(open) => { if (open) { payment.reset(); setAmount(String(remaining || "")); } }}>
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size={iconOnly ? "icon-sm" : "sm"}
            title={iconOnly ? t("collectPayment") : undefined}
          />
        }
      >
        <Wallet className="size-3.5" />
        {iconOnly ? <span className="sr-only">{t("collectPayment")}</span> : t("collectPayment")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("collectPayment")}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={onSubmit(recordGuestStayPayment, ({ left }) => {
            toast.error(t("guestPaymentTooMuch", { amount: formatTaka(left, 2) }));
            router.refresh();
          })}
          className="grid gap-4"
        >
          <input type="hidden" name="guestStayId" value={guestStayId} />
          <input type="hidden" name="propertyId" value={propertyId} />
          <input type="hidden" name="payments" value={payment.posted} />
          {returnTo ? <input type="hidden" name="returnTo" value={returnTo} /> : null}

          <p className="text-sm text-muted-foreground">{t("collectPaymentDesc")}</p>

          <FormField label={t("amount")} htmlFor="guestPaymentAmount" required>
            <Input
              id="guestPaymentAmount"
              name="amount"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0.01"
              max={remaining}
              required
              aria-invalid={over}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <p role={over ? "alert" : undefined} className={over ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
              {t(over ? "guestPaymentTooMuch" : "utilityRemainingDue", { amount: formatTaka(remaining, 2) })}
            </p>
          </FormField>

          <FormField label={t("paymentDate")} htmlFor="guestPaymentDate" required>
            <Input id="guestPaymentDate" name="date" type="date" max={dhakaTodayISO()} defaultValue={todayValue} required />
          </FormField>

          <PaymentWays state={payment} onUseSum={(cents) => setAmount(String(cents / 100))} />

          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>
              {t("cancel")}
            </DialogClose>
            <Button type="submit" disabled={isPending || over || !payment.ready}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
