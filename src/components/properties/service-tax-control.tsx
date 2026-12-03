"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useBillDraft, useBillSaver } from "@/components/properties/bill-form-session";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import { applyRememberedServiceTax, setServiceTax } from "@/lib/actions/service-tax";
import { formatTaka } from "@/lib/format";
import { parseTaxPercent, serviceTaxAmount } from "@/lib/service-tax";
import type { ServiceTaxUnit } from "@/lib/service-tax-data";

// Tick to charge service tax on this month's rent; the rate is typed per tenant and remembered.
export function ServiceTaxControl({ units, month, currentMonth }: { units: ServiceTaxUnit[]; month: string; currentMonth: string }) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const charged = units.some((unit) => unit.amount != null || unit.percent != null);
  const rates = [...new Set(units.map((unit) => unit.percent))];
  const saved = rates.length === 1 && rates[0] != null ? String(rates[0]) : "";
  const [ticked, setTicked] = useState(charged);
  const leaseIds = units.map((unit) => unit.leaseId);
  // The "utility:" prefix makes "prepare bill" refuse while a typed rate is still unsaved.
  const [typed, setTyped] = useBillDraft<string | null>(`utility:${leaseIds.join("+")}:${month}:tax`, null);
  const value = typed ?? saved;
  const percent = parseTaxPercent(value);
  const amount = units.reduce((sum, unit) => sum + (typed == null && unit.amount != null ? unit.amount : percent ? serviceTaxAmount(unit.rent, percent) : 0), 0);
  const unsaved = units.some((unit) => unit.amount == null) || (typed != null && typed !== saved);
  const locked = units.some((unit) => unit.paid);

  const missing = month === currentMonth && units.some((unit) => unit.percent != null && unit.amount == null);
  const applied = useRef(false);
  useEffect(() => {
    if (!missing || applied.current) return;
    applied.current = true;
    applyRememberedServiceTax(units.map((unit) => unit.leaseId), month).then((added) => { if (added) router.refresh(); });
  }, [missing, units, month, router]);

  function save(next: string | null) {
    startTransition(async () => {
      try {
        const result = await setServiceTax(leaseIds, month, next);
        if (!result.ok) {
          toast.error(t(result.error === "paid" ? "serviceTaxPaid" : "serviceTaxInvalid"));
          setTicked(charged);
          return;
        }
        setTyped(null);
        toast.success(t(next == null ? "serviceTaxRemoved" : "serviceTaxSaved"));
        router.refresh();
      } catch {
        toast.error(t("serviceTaxInvalid"));
      }
    });
  }

  // "Prepare bill" saves a typed rate too; a tick with no rate stops it.
  useBillSaver(`utility:${leaseIds.join("+")}:${month}:tax`, () => async () => {
    if (locked || !ticked || (typed == null && charged)) return true;
    if (!percent) {
      toast.error(t("serviceTaxInvalid"));
      return false;
    }
    const result = await setServiceTax(leaseIds, month, value);
    if (!result.ok) {
      toast.error(t(result.error === "paid" ? "serviceTaxPaid" : "serviceTaxInvalid"));
      return false;
    }
    setTyped(null);
    router.refresh();
    return true;
  });

  if (!units.length) return null;
  return (
    <div className="rounded-lg border px-3 py-2 print:hidden">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <label className="flex cursor-pointer items-center gap-2 font-medium">
          <input type="checkbox" className="size-4" checked={ticked} disabled={pending || locked}
            onChange={(event) => {
              const on = event.target.checked;
              setTicked(on);
              if (!on) { setTyped(null); if (charged) save(null); }
            }} />
          {t("utilityTypeServiceTax")}
        </label>
        {ticked ? (
          <>
            <span className="flex items-center gap-1.5">
              <Input type="number" inputMode="decimal" min={0.01} max={100} step="0.01" value={value} disabled={pending || locked}
                aria-label={t("serviceTaxRate")} placeholder={t("serviceTaxRate")} className="h-8 w-24"
                onChange={(event) => setTyped(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); if (percent) save(value); } }} />
              %
            </span>
            <Button type="button" size="sm" variant="outline" disabled={pending || locked || !percent || !unsaved} onClick={() => save(value)}>
              {t("serviceTaxAdd")}
            </Button>
            <span className="ms-auto font-semibold tabular-nums">{formatTaka(amount, 2)}</span>
          </>
        ) : null}
      </div>
      {ticked ? <p className="mt-1 text-xs text-muted-foreground">
        {locked ? t("serviceTaxPaid") : rates.length > 1 ? t("serviceTaxMixed") : t("serviceTaxHint")}
      </p> : null}
    </div>
  );
}
