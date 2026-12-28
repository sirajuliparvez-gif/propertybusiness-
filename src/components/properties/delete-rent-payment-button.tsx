"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  deleteTenantRentPayment,
  receiptBillPayments,
  type RentPaymentDeleteErrorCode,
} from "@/lib/actions/tenant-rent";
import { formatTaka, monthLabel } from "@/lib/format";
import { utilityTypeLabelKey } from "@/lib/utility-type-label";

type BillPayment = Awaited<ReturnType<typeof receiptBillPayments>>[number];

export function DeleteRentPaymentButton({
  paymentId,
  month,
  tenantLeaseId,
  returnTo,
}: {
  paymentId: string;
  month: string;
  tenantLeaseId: string;
  returnTo: string;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<RentPaymentDeleteErrorCode | null>(null);
  // Bill money taken on the same receipt; null while loading.
  const [bills, setBills] = useState<BillPayment[] | null>(null);
  const [alsoBills, setAlsoBills] = useState(false);
  const errorMessages: Record<RentPaymentDeleteErrorCode, string> = {
    missingFields: t("rentPaymentEditErrMissingFields"),
    notFound: t("rentPaymentEditErrNotFound"),
    notEditable: t("rentPaymentDeleteErrNotEditable"),
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setError(null);
          setBills(null);
          setAlsoBills(false);
          receiptBillPayments(paymentId, tenantLeaseId).then(setBills, () => setBills([]));
        }
      }}
    >
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title={t("deleteRentPayment")}
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
          />
        }
      >
        <Trash2 className="size-3.5" />
        <span className="sr-only">{t("deleteRentPayment")}</span>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("confirmDeleteRentPaymentTitle")}</DialogTitle>
          <DialogDescription>{t("confirmDeleteRentPaymentDesc", { month: monthLabel(month, locale) })}</DialogDescription>
        </DialogHeader>
        <form
          action={(formData: FormData) =>
            startTransition(async () => {
              const result = await deleteTenantRentPayment(formData);
              if (!result.ok) setError(result.error);
            })
          }
        >
          <input type="hidden" name="rentPaymentId" value={paymentId} />
          <input type="hidden" name="tenantLeaseId" value={tenantLeaseId} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <input type="hidden" name="alsoBills" value={alsoBills ? "true" : "false"} />
          {bills?.length ? (
            <div className="mb-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
              <p className="font-medium">{t("deleteRentReceiptBills")}</p>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                {bills.map((bill) => (
                  <li key={bill.id}>{t(utilityTypeLabelKey(bill.type))} · {monthLabel(bill.month, locale)} · {formatTaka(bill.amount, 2)}</li>
                ))}
              </ul>
              <label className="mt-2.5 flex items-start gap-2">
                <Checkbox checked={alsoBills} onCheckedChange={(on) => setAlsoBills(on === true)} className="mt-0.5" />
                <span>{t("deleteRentAlsoBills")}</span>
              </label>
              <p className="mt-1 text-xs text-muted-foreground">{t("deleteRentAlsoBillsHint")}</p>
            </div>
          ) : null}
          {error ? <p className="mb-3 text-sm text-destructive">{errorMessages[error]}</p> : null}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={isPending} />}>
              {t("cancel")}
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={isPending || bills == null}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              {t("deleteRentPayment")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
