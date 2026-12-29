"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, FileX } from "lucide-react";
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
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FormField } from "@/components/properties/form-field";
import { endLeaseAgreement } from "@/lib/actions/owner-lease";
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { formatTaka } from "@/lib/format";

export function EndLeaseAgreementButton({
  agreementId,
  propertyId,
  downpaymentAmount,
}: {
  agreementId: string;
  propertyId: string;
  downpaymentAmount?: number | null;
}) {
  const t = useTranslations("Properties");
  const { isPending, onSubmit } = useSafeSubmit(t("leaseEndedToast"));
  const [refundMethod, setRefundMethod] = useState("CASH");
  const hasDownpayment = !!downpaymentAmount && downpaymentAmount > 0;
  const [refund, setRefund] = useState(String(downpaymentAmount ?? ""));
  // What the owner keeps: nothing in the app follows it once the agreement has ended.
  const kept = Math.round(((downpaymentAmount ?? 0) - (Number(refund) || 0)) * 100) / 100;

  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" className="text-destructive hover:text-destructive" />}>
        <FileX className="size-3.5" />
        {t("endLease")}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("confirmEndLeaseTitle")}</DialogTitle>
          <DialogDescription>{t("confirmEndLeaseDesc")}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={onSubmit(endLeaseAgreement)}
          className="flex flex-col gap-3"
        >
          <input type="hidden" name="agreementId" value={agreementId} />
          <input type="hidden" name="propertyId" value={propertyId} />
          <input type="hidden" name="refundMethod" value={refundMethod} />

          {hasDownpayment ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={t("ownerRefundAmountLabel")} htmlFor="ownerRefundAmount">
                <Input
                  id="ownerRefundAmount"
                  name="refundAmount"
                  type="number"
                  step="any"
                  min={0}
                  max={downpaymentAmount ?? undefined}
                  value={refund}
                  onChange={(event) => setRefund(event.target.value)}
                />
              </FormField>
              <FormField label={t("paymentMethod")} htmlFor="ownerRefundMethod">
                <Select
                  value={refundMethod}
                  onValueChange={(v) => setRefundMethod(v ?? "NONE")}
                  items={[
                    { value: "NONE", label: t("noPaymentRecord") },
                    { value: "CASH", label: t("paymentMethodCash") },
                    { value: "BKASH", label: t("paymentMethodBkash") },
                    { value: "NAGAD", label: t("paymentMethodNagad") },
                    { value: "BANK", label: t("paymentMethodBank") },
                    { value: "OTHER", label: t("paymentMethodOther") },
                  ]}
                >
                  <SelectTrigger id="ownerRefundMethod" className="w-full">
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
              <p className="text-xs text-muted-foreground sm:col-span-2">
                {t("ownerRefundHint")}
              </p>
              {kept > 0 ? (
                <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm sm:col-span-2">
                  {t("ownerRefundShort", { amount: formatTaka(kept) })}
                </p>
              ) : null}
            </div>
          ) : null}

          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>
              {t("cancel")}
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t("endLease")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
