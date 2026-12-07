"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { adjustTenantDeposit } from "@/lib/actions/tenants";
import { formatTaka } from "@/lib/format";

// Corrects the advance still held, with a reason that goes to the change log.
export function AdjustDepositDialog({ leaseId, balance }: { leaseId: string; balance: number }) {
  const t = useTranslations("Properties");
  const [open, setOpen] = useState(false);
  const { isPending, onSubmit } = useSafeSubmit();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>
        <Pencil className="size-3.5" />
        {t("adjustDeposit")}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("adjustDeposit")}</DialogTitle>
          <DialogDescription>{t("adjustDepositDesc")}</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={onSubmit(adjustTenantDeposit, (result) => {
          if (result.ok) {
            toast.success(t("adjustDepositSaved"));
            setOpen(false);
          } else {
            toast.error(t(result.error === "changed" ? "adjustDepositChanged" : "adjustDepositInvalid"));
          }
        })}>
          <input type="hidden" name="leaseId" value={leaseId} />
          <input type="hidden" name="before" value={balance} />
          <p className="text-sm">{t("adjustDepositNow", { amount: formatTaka(balance) })}</p>
          <FormField label={t("adjustDepositAmount")} htmlFor="adjustDepositAmount" required>
            <Input id="adjustDepositAmount" name="amount" type="number" min={0} step="0.01" defaultValue={balance} required />
          </FormField>
          <FormField label={t("adjustDepositReason")} htmlFor="adjustDepositReason" required>
            <Textarea id="adjustDepositReason" name="reason" rows={2} required placeholder={t("adjustDepositReasonPlaceholder")} />
          </FormField>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>{t("cancel")}</DialogClose>
            <Button type="submit" disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
