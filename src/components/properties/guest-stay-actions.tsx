"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { LogIn, Ban, UserX, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EndBookingDialog } from "@/components/properties/end-booking-dialog";
import { RowMenu } from "@/components/properties/row-menu";
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { updateGuestStayStatus } from "@/lib/actions/guest-stays";

// Check-in is one click and the next step, so it is the button in view. Cancel and no-show cannot be taken back, so they ask first.
// Checkout (has a deposit-refund decision) is its own dialog component, not bundled in here.
export function GuestStayActions({
  guestStayId,
  propertyId,
  guestName,
  status,
  depositAmount,
  paidAmount,
  returnTo,
}: {
  guestStayId: string;
  propertyId: string;
  guestName: string;
  status: "RESERVED" | "CHECKED_IN" | "CHECKED_OUT" | "CANCELLED" | "NO_SHOW";
  depositAmount: number | null;
  paidAmount: number;
  returnTo?: string;
}) {
  const t = useTranslations("Properties");
  const { isPending, run } = useSafeSubmit();

  if (status !== "RESERVED") return null;

  function submitStatus(next: string, formData = new FormData()) {
    formData.set("guestStayId", guestStayId);
    formData.set("propertyId", propertyId);
    formData.set("status", next);
    if (returnTo) formData.set("returnTo", returnTo);
    // An answer back means it was refused: someone else is still in the room.
    run(() => updateGuestStayStatus(formData), (result) => { if (result) toast.error(t("roomOccupied", { guest: result.guest })); },
      t(next === "CHECKED_IN" ? "guestCheckedInToast" : next === "NO_SHOW" ? "guestNoShowToast" : "guestCancelledToast"));
  }

  return (
    <div className="flex items-center justify-end gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isPending}
        onClick={() => submitStatus("CHECKED_IN")}
      >
        {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <LogIn className="size-3.5" />}
        {t("checkInAction")}
      </Button>
      <RowMenu>
      <EndBookingDialog
        trigger={<Button type="button" variant="ghost" disabled={isPending} />}
        title={t("confirmNoShowTitle", { guest: guestName })}
        description={t("confirmNoShowDesc")}
        confirmLabel={t("markNoShow")}
        deposit={depositAmount ?? 0}
        paid={paidAmount}
        pending={isPending}
        onConfirm={(refund) => submitStatus("NO_SHOW", refund)}
      >
        <UserX className="size-3.5" />
        {t("markNoShow")}
      </EndBookingDialog>
      <EndBookingDialog
        trigger={<Button type="button" variant="ghost" className="text-destructive hover:text-destructive"
          disabled={isPending} />}
        title={t("confirmCancelBookingTitle", { guest: guestName })}
        description={t("confirmCancelBookingDesc")}
        confirmLabel={t("cancelBooking")}
        deposit={depositAmount ?? 0}
        paid={paidAmount}
        pending={isPending}
        onConfirm={(refund) => submitStatus("CANCELLED", refund)}
      >
        <Ban className="size-3.5" />
        {t("cancelBooking")}
      </EndBookingDialog>
      </RowMenu>
    </div>
  );
}
