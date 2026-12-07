"use client";

import { useTranslations } from "next-intl";
import { LogIn, Ban, UserX, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/confirm-action";
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { updateGuestStayStatus } from "@/lib/actions/guest-stays";

// Check-in is one click. Cancel and no-show cannot be taken back, so they ask first.
// Checkout (has a deposit-refund decision) is its own dialog component, not bundled in here.
export function GuestStayActions({
  guestStayId,
  propertyId,
  guestName,
  status,
  returnTo,
}: {
  guestStayId: string;
  propertyId: string;
  guestName: string;
  status: "RESERVED" | "CHECKED_IN" | "CHECKED_OUT" | "CANCELLED" | "NO_SHOW";
  returnTo?: string;
}) {
  const t = useTranslations("Properties");
  const { isPending, run } = useSafeSubmit();

  if (status !== "RESERVED") return null;

  function submitStatus(next: string) {
    const formData = new FormData();
    formData.set("guestStayId", guestStayId);
    formData.set("propertyId", propertyId);
    formData.set("status", next);
    if (returnTo) formData.set("returnTo", returnTo);
    run(() => updateGuestStayStatus(formData));
  }

  return (
    <div className="flex items-center justify-end gap-1">
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        disabled={isPending}
        title={t("checkInAction")}
        onClick={() => submitStatus("CHECKED_IN")}
      >
        {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <LogIn className="size-3.5" />}
        <span className="sr-only">{t("checkInAction")}</span>
      </Button>
      <ConfirmAction
        trigger={<Button type="button" variant="ghost" size="icon-sm" disabled={isPending} title={t("markNoShow")} />}
        title={t("confirmNoShowTitle", { guest: guestName })}
        description={t("confirmNoShowDesc")}
        confirmLabel={t("markNoShow")}
        pending={isPending}
        onConfirm={() => submitStatus("NO_SHOW")}
      >
        <UserX className="size-3.5" />
        <span className="sr-only">{t("markNoShow")}</span>
      </ConfirmAction>
      <ConfirmAction
        trigger={<Button type="button" variant="ghost" size="icon-sm" className="text-destructive hover:text-destructive"
          disabled={isPending} title={t("cancelBooking")} />}
        title={t("confirmCancelBookingTitle", { guest: guestName })}
        description={t("confirmCancelBookingDesc")}
        confirmLabel={t("cancelBooking")}
        pending={isPending}
        onConfirm={() => submitStatus("CANCELLED")}
      >
        <Ban className="size-3.5" />
        <span className="sr-only">{t("cancelBooking")}</span>
      </ConfirmAction>
    </div>
  );
}
