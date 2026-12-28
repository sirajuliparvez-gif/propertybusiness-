"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Power, UserX, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatTaka, monthLabel } from "@/lib/format";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { paidAfter } from "@/lib/salary-advance";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/properties/form-field";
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
  labelled = false,
  owed = [],
  paid = [],
  joinedAt,
}: {
  employeeId: string;
  propertyId: string | null;
  status: "ACTIVE" | "INACTIVE" | "TERMINATED";
  returnTo?: string;
  // Shows the words beside the icons, where there is room for them.
  labelled?: boolean;
  // Months of salary not fully paid yet, said before the staff member is let go.
  owed?: { month: string; gap: number }[];
  // Every month with salary paid, to say what comes back when they leave.
  paid?: { month: string; amount: number }[];
  // The first day they can have left on.
  joinedAt?: string;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const today = dhakaTodayISO();
  const [lastDay, setLastDay] = useState(today);
  // Salary runs up to the month of the last working day, so later months fall away.
  const owedThen = owed.filter((m) => m.month <= lastDay.slice(0, 7));
  // Paid for months after the last one worked: that money is to come back.
  const toReturn = paidAfter(paid, lastDay.slice(0, 7));
  const { isPending, onSubmit, run } = useSafeSubmit(t("employeeStatusUpdatedToast"));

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
    <div className={cn("flex items-center gap-1", labelled ? "flex-wrap" : "justify-end")}>
      {status === "ACTIVE" ? (
        // Switching off sits next to the pay button on phones, so it asks first.
        <ConfirmAction
          trigger={<Button type="button" variant="ghost" size={labelled ? "default" : "icon-sm"} disabled={isPending} title={t("deactivateEmployee")} />}
          title={t("confirmDeactivateEmployeeTitle")}
          description={t("confirmDeactivateEmployeeDesc")}
          confirmLabel={t("deactivateEmployee")}
          pending={isPending}
          onConfirm={() => switchTo("INACTIVE")}
        >
          {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Power className="size-3.5" />}
          <span className={labelled ? undefined : "sr-only"}>{t("deactivateEmployee")}</span>
        </ConfirmAction>
      ) : (
        <Button type="button" variant="ghost" size={labelled ? "default" : "icon-sm"} disabled={isPending} title={t("activateEmployee")}
          onClick={() => switchTo("ACTIVE")}>
          {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Power className="size-3.5" />}
          <span className={labelled ? undefined : "sr-only"}>{t("activateEmployee")}</span>
        </Button>
      )}

      <Dialog>
        <DialogTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size={labelled ? "default" : "icon-sm"}
              className="text-destructive hover:text-destructive"
              title={t("terminateEmployee")}
            />
          }
        >
          <UserX className="size-3.5" />
          <span className={labelled ? undefined : "sr-only"}>{t("terminateEmployee")}</span>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("confirmTerminateTitle")}</DialogTitle>
            <DialogDescription>{t("confirmTerminateDesc")}</DialogDescription>
          </DialogHeader>
          {owedThen.length ? (
            <div className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm">
              <p className="font-semibold">{t("terminateOwedTitle", { amount: formatTaka(owedThen.reduce((sum, m) => sum + m.gap, 0)) })}</p>
              <ul className="mt-1.5 max-h-32 overflow-y-auto">
                {owedThen.map((m) => (
                  <li key={m.month} className="flex justify-between gap-3">
                    <span>{monthLabel(m.month, locale)}</span>
                    <span className="tabular-nums">{formatTaka(m.gap)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-muted-foreground">{t("terminateOwedHint")}</p>
            </div>
          ) : null}
          {toReturn.total > 0 ? (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm">
              <p className="font-semibold">{t("terminateReturnTitle", { amount: formatTaka(toReturn.total) })}</p>
              <ul className="mt-1.5 max-h-32 overflow-y-auto">
                {toReturn.months.map((m) => (
                  <li key={m.month} className="flex justify-between gap-3">
                    <span>{monthLabel(m.month, locale)}</span>
                    <span className="tabular-nums">{formatTaka(m.amount)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-muted-foreground">{t("terminateReturnHint")}</p>
            </div>
          ) : null}
          <form onSubmit={onSubmit(terminateEmployee, undefined, t("employeeTerminatedToast"))} className="flex flex-col gap-3">
            <FormField label={t("terminateLastDay")} htmlFor={`lastDay-${employeeId}`} required>
              <Input id={`lastDay-${employeeId}`} name="lastDay" type="date" required min={joinedAt} max={today}
                value={lastDay} onChange={(event) => setLastDay(event.target.value)} />
              <p className="text-xs text-muted-foreground">{t("terminateLastDayHint")}</p>
            </FormField>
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
