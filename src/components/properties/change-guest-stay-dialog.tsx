"use client";

import { useState, type ReactElement } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CalendarDays, Loader2 } from "lucide-react";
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
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { changeGuestStay } from "@/lib/actions/guest-stays";
import { dhakaISO } from "@/lib/dhaka-time";
import { formatDate, formatTaka } from "@/lib/format";
import { nextDay, nightsBetween } from "@/lib/room-booking";

// The guest stays longer, leaves sooner or comes on another day.
export function ChangeGuestStayDialog({ booking, returnTo, trigger }: {
  booking: {
    id: string;
    propertyId: string;
    unitLabel: string;
    status: string;
    checkInDate: Date;
    checkOutDate: Date | null;
    ratePerNight: number;
    totalAmount: number;
    paidAmount: number;
  };
  returnTo?: string;
  trigger: ReactElement;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const { isPending, onSubmit } = useSafeSubmit(t("changeStaySaved"));
  const cameOn = dhakaISO(booking.checkInDate);
  const leaves = booking.checkOutDate ? dhakaISO(booking.checkOutDate) : nextDay(cameOn);
  const [from, setFrom] = useState(cameOn);
  const [to, setTo] = useState(leaves);
  const [total, setTotal] = useState(String(booking.totalAmount));
  const [problem, setProblem] = useState<string | null>(null);

  function reset() {
    setFrom(cameOn);
    setTo(leaves);
    setTotal(String(booking.totalAmount));
    setProblem(null);
  }

  // The total follows the nights, but never below what the guest has paid; the days as they were
  // bring back the total as it was.
  function changeDays(nextFrom: string, nextTo: string) {
    setFrom(nextFrom);
    setTo(nextTo);
    setProblem(null);
    if (!nextFrom || !nextTo || nextTo < nextFrom) return;
    setTotal(String(nextFrom === cameOn && nextTo === leaves ? booking.totalAmount
      : Math.max(booking.paidAmount, nightsBetween(nextFrom, nextTo) * booking.ratePerNight)));
  }

  const wrongDays = !!from && !!to && to < from;
  const belowPaid = total !== "" && Number(total) < booking.paidAmount;
  // Paid for more nights than they now stay.
  const paidForMore = !!from && !!to && !wrongDays && (from !== cameOn || to !== leaves)
    && nightsBetween(from, to) * booking.ratePerNight < booking.paidAmount;

  return (
    <Dialog onOpenChange={(open) => { if (open) reset(); }}>
      <DialogTrigger render={trigger}>
        <CalendarDays className="size-3.5" />
        {t("changeStay")}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("changeStay")}</DialogTitle>
          <DialogDescription>{t("changeStayHint")}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={onSubmit(changeGuestStay, (result) => {
            if ("clash" in result) {
              const { clash } = result;
              setProblem(t(clash.to ? "roomTaken" : "roomTakenOpen", {
                room: booking.unitLabel, guest: clash.guestName, from: formatDate(new Date(clash.from), locale),
                to: clash.to ? formatDate(new Date(clash.to), locale) : "",
              }));
            } else {
              setProblem("paid" in result ? t("changeStayBelowPaid", { amount: formatTaka(result.paid) }) : t("changeStayClosed"));
            }
          })}
          className="flex flex-col gap-3"
        >
          <input type="hidden" name="guestStayId" value={booking.id} />
          <input type="hidden" name="propertyId" value={booking.propertyId} />
          {returnTo ? <input type="hidden" name="returnTo" value={returnTo} /> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={t("checkInDateLabel")} htmlFor={`changeStayFrom-${booking.id}`} required>
              <Input
                id={`changeStayFrom-${booking.id}`}
                name="checkInDate"
                type="date"
                required
                value={from}
                readOnly={booking.status !== "RESERVED"}
                onChange={(event) => changeDays(event.target.value, to)}
              />
            </FormField>
            <FormField label={t("checkOutDateLabel")} htmlFor={`changeStayTo-${booking.id}`} required>
              <Input
                id={`changeStayTo-${booking.id}`}
                name="checkOutDate"
                type="date"
                required
                min={from || undefined}
                value={to}
                onChange={(event) => changeDays(from, event.target.value)}
              />
              {!wrongDays && from && to ? (
                <p className="text-xs text-muted-foreground">{nightsBetween(from, to)} {t("nightsLabel")}</p>
              ) : null}
            </FormField>
          </div>
          <FormField label={t("totalAmountLabel")} htmlFor={`changeStayTotal-${booking.id}`} required>
            <Input
              id={`changeStayTotal-${booking.id}`}
              name="totalAmount"
              type="number"
              step="any"
              min={0}
              required
              value={total}
              onChange={(event) => { setTotal(event.target.value); setProblem(null); }}
            />
          </FormField>
          {problem || belowPaid ? (
            <p role="alert" className="text-sm text-destructive">
              {problem ?? t("changeStayBelowPaid", { amount: formatTaka(booking.paidAmount) })}
            </p>
          ) : null}
          {paidForMore && !problem && !belowPaid ? (
            <p className="rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
              {t("changeStayPaidMore", { nights: nightsBetween(from, to), due: formatTaka(nightsBetween(from, to) * booking.ratePerNight), paid: formatTaka(booking.paidAmount) })}
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>{t("cancel")}</DialogClose>
            <Button type="submit" disabled={isPending || wrongDays || belowPaid}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
