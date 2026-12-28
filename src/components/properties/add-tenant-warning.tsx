"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { addTenantToUnit, type AddTenantWarning } from "@/lib/actions/units";
import { monthLabel } from "@/lib/format";

// Submits an add-tenant form. A warning from the server is kept, and the same form can be sent
// again with the person's answer (add anyway, or use the tenant already on record).
export function useAddTenantSubmit() {
  const [warning, setWarning] = useState<AddTenantWarning | null>(null);
  const [lastForm, setLastForm] = useState<FormData | null>(null);
  const t = useTranslations("Properties");
  const { isPending, run } = useSafeSubmit(t("tenantAddedToast"));

  function submit(formData: FormData) {
    setWarning(null);
    setLastForm(formData);
    // Success redirects, so a value here is always a warning.
    run(() => addTenantToUnit(formData), (result) => { if (result) setWarning(result); });
  }

  function resubmit(changes: Record<string, string>) {
    if (!lastForm) return;
    const next = new FormData();
    for (const [key, value] of lastForm.entries()) next.append(key, value);
    for (const [key, value] of Object.entries(changes)) next.set(key, value);
    submit(next);
  }

  // A plain submit handler, not a form `action`: React clears a form after its action runs, which
  // would wipe what was typed while a warning is on screen.
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit(new FormData(event.currentTarget));
  }

  return { onSubmit, resubmit, warning, isPending, clearWarning: () => setWarning(null) };
}

export function AddTenantWarningPanel({
  warning,
  isPending,
  resubmit,
  onUseExisting,
}: {
  warning: AddTenantWarning;
  isPending: boolean;
  resubmit: (changes: Record<string, string>) => void;
  // Lets the form show the tenant that was picked, so a later submit sends the same choice.
  onUseExisting: (tenantId: string) => void;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();

  return (
    <div role="alert" className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm sm:col-span-2">
      <p className="flex gap-2 font-medium text-amber-800 dark:text-amber-300">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        {warning.error === "overlapUnit" && warning.unitLabel ? `${t("unit")} ${warning.unitLabel}: ` : null}
        {warning.error === "overlapUnit"
          ? t("addTenantOverlapUnit", { tenant: warning.tenantName, month: monthLabel(warning.month, locale) })
          : warning.error === "overlapTenant"
            ? t("addTenantOverlapTenant", { property: warning.propertyName, unit: warning.unitLabel, month: monthLabel(warning.month, locale) })
            : t("addTenantDuplicate")}
      </p>
      {warning.error === "duplicateTenant" ? (
        <div className="flex flex-col gap-2">
          {warning.matches.map((match) => (
            <Button
              key={match.id}
              type="button"
              size="sm"
              disabled={isPending}
              className="justify-start"
              onClick={() => {
                onUseExisting(match.id);
                resubmit({ tenantMode: "existing", tenantId: match.id });
              }}
            >
              {t("addTenantUseExisting", { name: match.name })}
              {match.contactInfo ? <span className="font-mono text-xs opacity-80">· {match.contactInfo}</span> : null}
            </Button>
          ))}
          <Button type="button" size="sm" variant="outline" disabled={isPending} onClick={() => resubmit({ confirmDuplicate: "1" })}>
            {t("addTenantKeepNew")}
          </Button>
        </div>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">{t("addTenantOverlapHint")}</p>
          <Button type="button" size="sm" variant="outline" disabled={isPending} className="self-start" onClick={() => resubmit({ confirmOverlap: "1" })}>
            {isPending ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {t("addTenantOverlapConfirm")}
          </Button>
        </>
      )}
    </div>
  );
}
