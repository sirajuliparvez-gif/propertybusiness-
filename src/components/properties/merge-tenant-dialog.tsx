"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { GitMerge, Loader2 } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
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
import { listTenantMergeChoices, mergeTenants, type MergeTenantsResult } from "@/lib/actions/tenant-merge";
import { mergeContactInfo, type MergeChoice } from "@/lib/tenant-merge";
import { tenantNameKey } from "@/lib/tenant-match";

type MergeError = Extract<MergeTenantsResult, { ok: false }>["error"] | "load";

// Admin-only: folds another tenant record that is really the same shop (e.g. "X (২)") into this one,
// so its units show on one row of the rent page and print on one bill.
export function MergeTenantDialog({
  tenantId,
  propertyId,
  tenantName,
  contactInfo,
}: {
  tenantId: string;
  propertyId: string;
  tenantName: string;
  contactInfo: string | null;
}) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<MergeChoice[] | null>(null);
  const [unitLabels, setUnitLabels] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<MergeChoice | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<MergeError | null>(null);
  const [isPending, startTransition] = useTransition();

  const reset = () => {
    setChoices(null);
    setQuery("");
    setPicked(null);
    setConfirmed(false);
    setError(null);
  };

  const load = () =>
    startTransition(async () => {
      try {
        const loaded = await listTenantMergeChoices(tenantId, propertyId);
        setUnitLabels(loaded.units);
        setChoices(loaded.choices);
      } catch {
        setError("load");
      }
    });

  const key = tenantNameKey(query);
  const shown = (choices ?? [])
    .filter((choice) => !key || tenantNameKey(choice.name).includes(key) || (choice.contactInfo ?? "").includes(query.trim()) || choice.units.some((unit) => unit.includes(query.trim())))
    .slice(0, 30);
  const errorKey = { notFound: "mergeTenantNotFound", sameTenant: "mergeTenantSame", load: "mergeTenantLoadFailed" } as const;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        reset();
        if (next) load();
      }}
    >
      <DialogTrigger render={<Button type="button" variant="outline" />}>
        <GitMerge className="size-3.5" />
        {t("mergeTenant")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("mergeTenantTitle", { name: tenantName })}</DialogTitle>
          <DialogDescription>{t("mergeTenantHint")}</DialogDescription>
        </DialogHeader>

        {picked ? (
          <form
            action={(formData: FormData) =>
              startTransition(async () => {
                setError(null);
                const result = await mergeTenants(formData);
                if (!result.ok) {
                  setError(result.error);
                  return;
                }
                toast.success(t("mergeTenantDone", { name: picked.name, kept: tenantName }));
                setOpen(false);
                reset();
                router.refresh();
              })
            }
            className="flex flex-col gap-3"
          >
            <input type="hidden" name="keepTenantId" value={tenantId} />
            <input type="hidden" name="removeTenantId" value={picked.id} />
            <div className="rounded-lg border bg-muted/30 p-3 text-sm leading-relaxed">
              <p className="font-semibold">{t("mergeTenantAfter")}</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                <li>{t("mergeTenantKeepName", { name: tenantName })}</li>
                <li>{t("mergeTenantUnits", { units: [...unitLabels, ...picked.units].join(", ") || "—" })}</li>
                <li>{t("mergeTenantPhones", { phones: mergeContactInfo(contactInfo, picked.contactInfo) ?? "—" })}</li>
                <li className="font-medium text-destructive">{t("mergeTenantRemoved", { name: picked.name })}</li>
                <li>{t("mergeTenantMoneySafe")}</li>
              </ul>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={confirmed} onCheckedChange={(on) => setConfirmed(on === true)} className="mt-0.5" />
              <span>{t("mergeTenantConfirm", { name: picked.name, kept: tenantName })}</span>
            </label>
            {error ? <p role="alert" className="text-sm text-destructive">{t(errorKey[error])}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={isPending} onClick={() => { setPicked(null); setConfirmed(false); }}>
                {t("mergeTenantBack")}
              </Button>
              <Button type="submit" disabled={isPending || !confirmed}>
                {isPending ? <Loader2 className="size-4 animate-spin" /> : <GitMerge className="size-4" />}
                {t("mergeTenantSave")}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="flex flex-col gap-3">
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("mergeTenantSearch")}
              aria-label={t("mergeTenantSearch")}
            />
            {error ? (
              <p role="alert" className="text-sm text-destructive">{t(errorKey[error])}</p>
            ) : choices == null ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />{t("mergeTenantLoading")}</p>
            ) : shown.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("mergeTenantNone")}</p>
            ) : (
              <ul className="max-h-80 space-y-1.5 overflow-y-auto" aria-label={t("mergeTenantPick")}>
                {shown.map((choice) => (
                  <li key={choice.id}>
                    <button
                      type="button"
                      onClick={() => setPicked(choice)}
                      className="w-full rounded-lg border px-3 py-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <span className="block font-medium">{choice.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {choice.units.length ? t("mergeTenantChoiceUnits", { units: choice.units.join(", ") }) : t("mergeTenantNoActiveUnit")}
                        {choice.contactInfo ? ` · ${choice.contactInfo}` : ""}
                        {choice.sameProperty ? ` · ${t("mergeTenantSameMarket")}` : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" />}>{t("cancel")}</DialogClose>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
