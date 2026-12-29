"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Plus, Split } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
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
import { splitUnit, type SplitUnitResult } from "@/lib/actions/units";
import { MAX_UNIT_LABEL_LENGTH } from "@/lib/unit-label-key";

const MAX_PARTS = 6;

// Splits an empty unit (e.g. "১-২") into several new units in one step.
export function SplitUnitDialog({ unitId, propertyId, unitLabel }: { unitId: string; propertyId: string; unitLabel: string }) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [parts, setParts] = useState(2);
  const [failure, setFailure] = useState<Extract<SplitUnitResult, { ok: false }> | null>(null);
  const [isPending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      setFailure(null);
      const result = await splitUnit(formData);
      if (!result.ok) {
        setFailure(result);
        return;
      }
      toast.success(t("splitUnitDone", { label: unitLabel, labels: result.labels.join(", ") }));
      setOpen(false);
      router.refresh();
    });
  }

  const message = failure
    ? {
        occupied: t("splitUnitErrOccupied"),
        booked: t("roomHasBooking", { guest: failure.label ?? "" }),
        tooFew: t("splitUnitErrTooFew"),
        duplicateLabel: t("splitUnitErrDuplicate", { label: failure.label ?? "" }),
        labelTooLong: t("splitUnitErrTooLong", { label: failure.label ?? "" }),
        notFound: t("splitUnitErrNotFound"),
      }[failure.error]
    : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setParts(2);
          setFailure(null);
        }
      }}
    >
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>
        <Split className="size-3.5" />
        {t("splitUnit")}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("splitUnitTitle", { label: unitLabel })}</DialogTitle>
          <DialogDescription>{t("splitUnitDesc", { label: unitLabel })}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} onChange={() => setFailure(null)} className="flex flex-col gap-3">
          <input type="hidden" name="unitId" value={unitId} />
          <input type="hidden" name="propertyId" value={propertyId} />
          <div className="grid gap-3 sm:grid-cols-2">
            {Array.from({ length: parts }, (_, index) => (
              <FormField key={index} label={t("splitUnitLabel", { n: index + 1 })} htmlFor={`split-${unitId}-${index}`} required>
                <Input id={`split-${unitId}-${index}`} name="label" required maxLength={MAX_UNIT_LABEL_LENGTH} autoComplete="off" />
              </FormField>
            ))}
          </div>
          {parts < MAX_PARTS ? (
            <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => setParts((n) => n + 1)}>
              <Plus className="size-3.5" />
              {t("splitUnitAddMore")}
            </Button>
          ) : null}
          {message ? <p role="alert" className="text-sm text-destructive">{message}</p> : null}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={isPending} />}>
              {t("cancel")}
            </DialogClose>
            <Button type="submit" disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <Split className="size-3.5" />}
              {t("splitUnitConfirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
