"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, Loader2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { setOwnerRentMonthsBehind } from "@/lib/actions/owner-lease";
import { monthLabel } from "@/lib/format";
import { OWNER_RENT_MONTHS_BEHIND, ownerRentMonthFor } from "@/lib/market-owner-rent";
import { cn } from "@/lib/utils";

// Whether this owner is paid the running month's rent or the month before's. Opens from the name of
// the month whose rent is shown.
export function OwnerRentTimingDialog({ propertyId, marketName, monthsBehind, month }: {
  propertyId: string;
  marketName: string;
  monthsBehind: number;
  // The month being looked at, for the examples.
  month: string;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const { isPending, run } = useSafeSubmit();
  const names = { now: monthLabel(month, locale), before: monthLabel(ownerRentMonthFor(month, 1), locale) };

  function choose(value: number) {
    if (value === monthsBehind) { setOpen(false); return; }
    run(() => setOwnerRentMonthsBehind(propertyId, value), () => {
      setOpen(false);
      toast.success(t("ownerRentTimingSaved"));
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="link" title={t("ownerRentTimingChange")}
        className="h-auto justify-start gap-1 p-0 text-left text-xs font-normal whitespace-normal text-foreground underline decoration-muted-foreground/40 max-md:py-1.5" />}>
        {t("ownerRentOfMonth", { month: monthLabel(ownerRentMonthFor(month, monthsBehind), locale) })}
        <Pencil className="size-3 text-muted-foreground" aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("ownerRentTimingTitle", { market: marketName })}</DialogTitle>
          <DialogDescription>{t("ownerRentTimingHint")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {OWNER_RENT_MONTHS_BEHIND.map((value) => (
            <Button key={value} type="button" variant="outline" disabled={isPending} aria-pressed={value === monthsBehind}
              onClick={() => choose(value)}
              className={cn("h-auto min-h-14 justify-between gap-3 px-4 py-3 text-left whitespace-normal", value === monthsBehind && "border-primary bg-primary/5")}>
              <span className="grid gap-0.5">
                <span className="text-base font-semibold">{t(`ownerRentTiming${value}`)}</span>
                <span className="text-sm font-normal text-muted-foreground">{t(`ownerRentTiming${value}Example`, names)}</span>
              </span>
              {value === monthsBehind ? <Check className="size-5 shrink-0 text-primary" /> : isPending ? <Loader2 className="size-4 shrink-0 animate-spin" /> : null}
            </Button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
