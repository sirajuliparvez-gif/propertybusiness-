"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, Loader2, UserMinus } from "lucide-react";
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
import { vacateTenantLease } from "@/lib/actions/units";
import { formatTaka } from "@/lib/format";
import { cn } from "@/lib/utils";

// The one "tenant has left" dialog, used by the tenant lists, the tenant page and the unit
// dialog: it shows what is still owed and the deposit held before anything is changed.
export function VacateTenantDialog({
  leaseId,
  propertyId,
  tenantName,
  unitLabel,
  currentDownpaymentBalance,
  dueAmount,
  dueMonths,
  returnTo,
  iconOnly = false,
}: {
  leaseId: string;
  propertyId: string;
  tenantName: string;
  unitLabel: string;
  currentDownpaymentBalance: number;
  dueAmount: number;
  dueMonths: number;
  returnTo?: string;
  iconOnly?: boolean;
}) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [refundMethod, setRefundMethod] = useState("NONE");
  const [failed, setFailed] = useState(false);
  const methods = [
    { value: "NONE", label: t("noPaymentRecord") },
    { value: "CASH", label: t("paymentMethodCash") },
    { value: "BKASH", label: t("paymentMethodBkash") },
    { value: "NAGAD", label: t("paymentMethodNagad") },
    { value: "BANK", label: t("paymentMethodBank") },
    { value: "OTHER", label: t("paymentMethodOther") },
  ];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setFailed(false);
          setRefundMethod("NONE");
        }
      }}
    >
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size={iconOnly ? "icon-sm" : "sm"}
            className="text-destructive hover:text-destructive"
            title={iconOnly ? t("moveOutButton") : undefined}
          />
        }
      >
        <UserMinus className="size-3.5" />
        {iconOnly ? <span className="sr-only">{t("moveOutButton")}</span> : t("moveOutButton")}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("moveOutTitle", { name: tenantName })}</DialogTitle>
        </DialogHeader>
        <form
          action={(formData: FormData) =>
            startTransition(async () => {
              setFailed(false);
              const result = await vacateTenantLease(formData);
              if (!result.ok) {
                setFailed(true);
                router.refresh();
                return;
              }
              toast.success(t("moveOutDone", { name: tenantName, unit: unitLabel }), {
                action: { label: t("moveOutAddTenant"), onClick: () => router.push("/vacant-units") },
                duration: 10000,
              });
              setOpen(false);
              // Refresh either way so the row moves to the other tab even when returnTo is this page.
              if (returnTo) router.push(returnTo);
              router.refresh();
            })
          }
          className="flex flex-col gap-3"
        >
          <input type="hidden" name="leaseId" value={leaseId} />
          <input type="hidden" name="propertyId" value={propertyId} />
          <input type="hidden" name="refundMethod" value={refundMethod} />

          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-sm">
            <dt className="text-muted-foreground">{t("moveOutDueRent")}</dt>
            <dd className={cn("text-right font-mono font-semibold tabular-nums", dueAmount > 0 ? "text-destructive" : "text-success")}>
              {dueAmount > 0 ? `${formatTaka(dueAmount)} · ${t("moveOutDueMonths", { count: dueMonths })}` : t("leftNoDue")}
            </dd>
            <dt className="text-muted-foreground">{t("moveOutDeposit")}</dt>
            <dd className="text-right font-mono font-semibold tabular-nums">{formatTaka(currentDownpaymentBalance)}</dd>
          </dl>

          {dueAmount > 0 ? (
            <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">{t("moveOutDuesNote")}</p>
          ) : null}

          {currentDownpaymentBalance > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={t("refundAmount")} htmlFor={`vacateRefundAmount-${leaseId}`}>
                <Input
                  id={`vacateRefundAmount-${leaseId}`}
                  name="refundAmount"
                  type="number"
                  step="any"
                  min={0}
                  max={currentDownpaymentBalance}
                  defaultValue={currentDownpaymentBalance}
                />
              </FormField>
              <FormField label={t("paymentMethod")} htmlFor={`vacateRefundMethod-${leaseId}`}>
                <Select value={refundMethod} onValueChange={(v) => setRefundMethod(v ?? "NONE")} items={methods}>
                  <SelectTrigger id={`vacateRefundMethod-${leaseId}`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {methods.map((method) => (
                      <SelectItem key={method.value} value={method.value}>{method.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <p className="text-xs text-muted-foreground sm:col-span-2">{t("refundHint")}</p>
            </div>
          ) : null}

          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {(["moveOutPointList", "moveOutPointUnit", "moveOutPointHistory"] as const).map((key) => (
              <li key={key} className="flex items-center gap-1.5">
                <Check className="size-3.5 text-success" />
                {t(key)}
              </li>
            ))}
          </ul>

          {failed ? <p role="alert" className="text-sm text-destructive">{t("moveOutAlreadyDone")}</p> : null}

          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={isPending} />}>
              {t("cancel")}
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <UserMinus className="size-3.5" />}
              {t("moveOutConfirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
