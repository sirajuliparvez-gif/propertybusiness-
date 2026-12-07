"use client";

import { useTranslations } from "next-intl";
import { Power, UserX, Loader2 } from "lucide-react";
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
import { updateEmployeeStatus, terminateEmployee } from "@/lib/actions/employees";
import { ConfirmAction } from "@/components/confirm-action";
import { useSafeSubmit } from "@/hooks/use-safe-submit";

export function EmployeeActions({
  employeeId,
  propertyId,
  status,
  returnTo,
}: {
  employeeId: string;
  propertyId: string | null;
  status: "ACTIVE" | "INACTIVE" | "TERMINATED";
  returnTo?: string;
}) {
  const t = useTranslations("Properties");
  const { isPending, onSubmit, run } = useSafeSubmit();

  function switchTo(next: "ACTIVE" | "INACTIVE") {
    const formData = new FormData();
    formData.set("employeeId", employeeId);
    formData.set("propertyId", propertyId ?? "");
    formData.set("status", next);
    if (returnTo) formData.set("returnTo", returnTo);
    run(() => updateEmployeeStatus(formData));
  }

  if (status === "TERMINATED") {
    return <span className="text-xs text-muted-foreground">—</span>;
  }

  return (
    <div className="flex items-center justify-end gap-1">
      {status === "ACTIVE" ? (
        // Switching off sits next to the pay button on phones, so it asks first.
        <ConfirmAction
          trigger={<Button type="button" variant="ghost" size="icon-sm" disabled={isPending} title={t("deactivateEmployee")} />}
          title={t("confirmDeactivateEmployeeTitle")}
          description={t("confirmDeactivateEmployeeDesc")}
          confirmLabel={t("deactivateEmployee")}
          pending={isPending}
          onConfirm={() => switchTo("INACTIVE")}
        >
          {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Power className="size-3.5" />}
          <span className="sr-only">{t("deactivateEmployee")}</span>
        </ConfirmAction>
      ) : (
        <Button type="button" variant="ghost" size="icon-sm" disabled={isPending} title={t("activateEmployee")}
          onClick={() => switchTo("ACTIVE")}>
          {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Power className="size-3.5" />}
          <span className="sr-only">{t("activateEmployee")}</span>
        </Button>
      )}

      <Dialog>
        <DialogTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="text-destructive hover:text-destructive"
              title={t("terminateEmployee")}
            />
          }
        >
          <UserX className="size-3.5" />
          <span className="sr-only">{t("terminateEmployee")}</span>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("confirmTerminateTitle")}</DialogTitle>
            <DialogDescription>{t("confirmTerminateDesc")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit(terminateEmployee)}>
            <input type="hidden" name="employeeId" value={employeeId} />
            <input type="hidden" name="propertyId" value={propertyId ?? ""} />
            {returnTo ? <input type="hidden" name="returnTo" value={returnTo} /> : null}
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" />}>
                {t("cancel")}
              </DialogClose>
              <Button type="submit" variant="destructive" disabled={isPending}>
                {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                {t("terminateEmployee")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
