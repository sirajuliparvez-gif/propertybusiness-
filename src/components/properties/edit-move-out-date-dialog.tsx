"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { CalendarDays, Loader2 } from "lucide-react";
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
import { moveOutErrorKey } from "@/components/properties/move-out-error";
import { updateMoveOutDate, type MoveOutDateResult } from "@/lib/actions/units";
import { dhakaISO, dhakaTodayISO } from "@/lib/dhaka-time";
import { monthLabel } from "@/lib/format";
import { isISODate, lastRentMonth } from "@/lib/move-out-date";

type MoveOutDateErrorCode = Extract<MoveOutDateResult, { ok: false }>["error"];

// Fixes the day a former tenant left, for a move-out that was entered after the fact.
export function EditMoveOutDateDialog({
  leaseId,
  propertyId,
  tenantName,
  startDate,
  movedOutAt,
}: {
  leaseId: string;
  propertyId: string;
  tenantName: string;
  startDate: Date | string;
  movedOutAt: Date | string | null;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<MoveOutDateErrorCode | null>(null);
  const initial = movedOutAt ? dhakaISO(movedOutAt) : dhakaTodayISO();
  const [date, setDate] = useState(initial);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setError(null);
          setDate(initial);
        }
      }}
    >
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>
        <CalendarDays className="size-3.5" />
        {t("editMoveOutDate")}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("editMoveOutDateTitle", { name: tenantName })}</DialogTitle>
          <DialogDescription>{t("editMoveOutDateHint")}</DialogDescription>
        </DialogHeader>
        <form
          action={(formData: FormData) =>
            startTransition(async () => {
              setError(null);
              const result = await updateMoveOutDate(formData);
              if (!result.ok) {
                setError(result.error);
                return;
              }
              toast.success(t("editMoveOutDateDone"));
              setOpen(false);
              router.refresh();
            })
          }
          className="flex flex-col gap-3"
        >
          <input type="hidden" name="leaseId" value={leaseId} />
          <input type="hidden" name="propertyId" value={propertyId} />
          <FormField label={t("moveOutDate")} htmlFor={`moveOutDate-${leaseId}`} required>
            <Input
              id={`moveOutDate-${leaseId}`}
              name="moveOutDate"
              type="date"
              required
              value={date}
              min={dhakaISO(startDate)}
              max={dhakaTodayISO()}
              onChange={(event) => setDate(event.target.value)}
            />
          </FormField>
          {isISODate(date) ? (
            <p className="-mt-1 text-xs text-muted-foreground">
              {t("moveOutLastMonth", { month: monthLabel(lastRentMonth(date), locale) })}
            </p>
          ) : null}
          {error ? <p role="alert" className="text-sm text-destructive">{t(moveOutErrorKey(error))}</p> : null}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={isPending} />}>
              {t("cancel")}
            </DialogClose>
            <Button type="submit" disabled={isPending || date === initial}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t("editMoveOutDateSave")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
