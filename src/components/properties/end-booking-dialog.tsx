"use client";

import { useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { PaymentMethodPicker } from "@/components/properties/payment-method-picker";
import { formatTaka } from "@/lib/format";

// Asks before a booking is cancelled or marked as a no-show, and settles the deposit held for it.
export function EndBookingDialog({ trigger, children, title, description, confirmLabel, deposit, paid, pending, onConfirm }: {
  trigger: ReactElement;
  children: ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  // The guest's own money held, and room rent already taken.
  deposit: number;
  paid: number;
  pending: boolean;
  onConfirm: (refund: FormData) => void;
}) {
  const t = useTranslations("Properties");
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState("CASH");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger}>{children}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            onConfirm(new FormData(event.currentTarget));
          }}
        >
          {deposit > 0 ? (
            <>
              <p className="rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-sm font-semibold">
                {t("bookingDepositHeld", { amount: formatTaka(deposit) })}
              </p>
              <FormField label={t("depositRefundAmount")} htmlFor="bookingRefundAmount">
                <Input id="bookingRefundAmount" name="refundAmount" type="number" step="any" min={0} max={deposit} required defaultValue={deposit} />
              </FormField>
              <p className="-mt-2 text-xs text-muted-foreground">{t("bookingDepositKeepHint")}</p>
              <PaymentMethodPicker value={method} onChange={setMethod} name="refundMethod" />
            </>
          ) : null}
          {paid > 0 ? (
            <p className="rounded-lg bg-muted px-3 py-2 text-sm">{t("bookingRentKept", { amount: formatTaka(paid) })}</p>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>{t("cancel")}</DialogClose>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
