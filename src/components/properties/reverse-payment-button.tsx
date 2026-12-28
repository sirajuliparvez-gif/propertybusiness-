"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
  reverseAdvanceDeduction,
  reverseOwnerRentPayment,
  reverseRentPayment,
  reverseSalaryPayment,
  reverseUtilityPayment,
  type PaymentReversalErrorCode,
} from "@/lib/actions/payment-reversal";

const KINDS = {
  salary: { action: reverseSalaryPayment, description: "reversePaymentSalaryDesc" },
  utility: { action: reverseUtilityPayment, description: "reversePaymentUtilityDesc" },
  rent: { action: reverseRentPayment, description: "reversePaymentRentDesc" },
  ownerRent: { action: reverseOwnerRentPayment, description: "reversePaymentOwnerRentDesc" },
  // Rent taken out of the advance; its id is the deduction's.
  advance: { action: reverseAdvanceDeduction, description: "reversePaymentAdvanceDesc" },
} as const;

// Admin-only undo for one mistaken payment. The payment entry is deleted and the salary month,
// bill or rent month shows as owed again.
export function ReversePaymentButton({ transactionId, kind, compact = false, detail }: {
  transactionId: string;
  kind: keyof typeof KINDS;
  compact?: boolean;
  // Which payment this is, said in the question, where several stand side by side.
  detail?: string;
}) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<PaymentReversalErrorCode | null>(null);
  const [isPending, startTransition] = useTransition();
  const errorMessages: Record<PaymentReversalErrorCode, string> = {
    missingFields: t("reversePaymentErrMissing"),
    notFound: t("reversePaymentErrNotFound"),
    notReversible: t("reversePaymentErrNotReversible"),
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) setError(null); }}>
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size={compact ? "icon-sm" : "sm"}
            title={t("reversePayment")}
            aria-label={detail ? `${t("reversePayment")}: ${detail}` : t("reversePayment")}
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
          />
        }
      >
        <Undo2 className="size-3.5" />
        {compact ? null : t("reversePayment")}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("reversePaymentTitle")}</DialogTitle>
          <DialogDescription>{t(KINDS[kind].description)}</DialogDescription>
        </DialogHeader>
        {detail ? <p className="rounded-lg bg-muted px-3 py-2 font-semibold tabular-nums">{detail}</p> : null}
        <form
          action={(formData: FormData) =>
            startTransition(async () => {
              setError(null);
              const result = await KINDS[kind].action(formData);
              if (!result.ok) {
                setError(result.error);
                return;
              }
              toast.success(t("reversePaymentSuccess"));
              setOpen(false);
              router.refresh();
            })
          }
        >
          <input type="hidden" name="transactionId" value={transactionId} />
          {error ? <p role="alert" className="mb-3 text-sm text-destructive">{errorMessages[error]}</p> : null}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={isPending} />}>{t("cancel")}</DialogClose>
            <Button type="submit" variant="destructive" disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <Undo2 className="size-4" />}
              {t("reversePayment")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
