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
import { parseServiceTaxRate, serviceTaxAmount, type ServiceTaxKind } from "@/lib/service-tax";
import type { ServiceTaxUnit } from "@/lib/service-tax-data";

// Tick to add the service charge to this month's bill, as a percentage of rent or a flat amount.
// What is typed is remembered per tenant.
export function ServiceTaxControl({ units, month, currentMonth }: { units: ServiceTaxUnit[]; month: string; currentMonth: string }) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const charged = units.some((unit) => unit.amount != null || unit.rate != null);
  const rates = [...new Set(units.map((unit) => (unit.rate ? `${unit.rate.kind}:${unit.rate.value}` : "")))];
  const shared = rates.length === 1 ? units[0]?.rate : null;
  const savedKind: ServiceTaxKind = units.find((unit) => unit.rate)?.rate?.kind ?? "percent";
  const saved = shared ? String(shared.value) : "";
  const [ticked, setTicked] = useState(charged);
  const leaseIds = units.map((unit) => unit.leaseId);
  // The "utility:" prefix makes "prepare bill" refuse while a typed rate is still unsaved.
  const [typed, setTyped] = useBillDraft<{ kind: ServiceTaxKind; value: string } | null>(`utility:${leaseIds.join("+")}:${month}:tax`, null);
  const kind = typed?.kind ?? savedKind;
  const value = typed?.value ?? saved;
  const rate = parseServiceTaxRate(kind, value);
  const amount = units.reduce((sum, unit) => sum + (typed == null && unit.amount != null ? unit.amount : rate ? serviceTaxAmount(unit.rent, rate) : 0), 0);
  const unsaved = units.some((unit) => unit.amount == null) || (typed != null && (typed.kind !== savedKind || typed.value !== saved));
  const invalidKey = kind === "flat" ? "serviceTaxInvalidFlat" : "serviceTaxInvalid";
  const locked = units.some((unit) => unit.paid);

  const missing = month === currentMonth && units.some((unit) => unit.rate != null && unit.amount == null);
  const applied = useRef(false);
  useEffect(() => {
    if (!missing || applied.current) return;
    applied.current = true;
    applyRememberedServiceTax(units.map((unit) => unit.leaseId), month).then((added) => { if (added) router.refresh(); });
  }, [missing, units, month, router]);

  function save(next: { kind: ServiceTaxKind; value: string } | null) {
    startTransition(async () => {
      try {
        const result = await setServiceTax(leaseIds, month, next);
        if (!result.ok) {
          toast.error(t(result.error === "paid" ? "serviceTaxPaid" : invalidKey));
          setTicked(charged);
          return;
        }
        setTyped(null);
        toast.success(t(next == null ? "serviceTaxRemoved" : "serviceTaxSaved"));
        router.refresh();
      } catch {
        toast.error(t(invalidKey));
      }
    });
  }

  // "Prepare bill" saves a typed rate too; a tick with no rate stops it.
  useBillSaver(`utility:${leaseIds.join("+")}:${month}:tax`, () => async () => {
    if (locked || !ticked || (typed == null && charged)) return true;
    if (!rate) {
      toast.error(t(invalidKey));
      return false;
    }
    const result = await setServiceTax(leaseIds, month, { kind, value });
    if (!result.ok) {
      toast.error(t(result.error === "paid" ? "serviceTaxPaid" : invalidKey));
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
            <span className="flex gap-1" role="radiogroup" aria-label={t("serviceTaxKind")}>
              {(["percent", "flat"] as const).map((option) => (
                <Button key={option} type="button" size="sm" role="radio" aria-checked={kind === option}
                  variant={kind === option ? "default" : "outline"} disabled={pending || locked}
                  // A number typed as a percentage means something else as taka, so it is not carried over.
                  onClick={() => { if (option !== kind) setTyped(option === savedKind ? null : { kind: option, value: "" }); }}>
                  {option === "percent" ? "%" : t("serviceTaxFlat")}
                </Button>
              ))}
            </span>
            <span className="flex items-center gap-1.5">
              {kind === "flat" ? "৳" : null}
              <Input type="number" inputMode="decimal" min={0.01} max={kind === "percent" ? 100 : undefined} step="0.01" value={value} disabled={pending || locked}
                aria-label={t(kind === "flat" ? "serviceTaxAmountLabel" : "serviceTaxRate")} placeholder={t(kind === "flat" ? "serviceTaxAmountLabel" : "serviceTaxRate")} className="h-8 w-24"
                onChange={(event) => setTyped({ kind, value: event.target.value })}
                onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); if (rate) save({ kind, value }); } }} />
              {kind === "percent" ? "%" : null}
            </span>
            <Button type="button" size="sm" variant="outline" disabled={pending || locked || !rate || !unsaved} onClick={() => save({ kind, value })}>
              {t("serviceTaxAdd")}
            </Button>
            <span className="ms-auto font-semibold tabular-nums">{formatTaka(amount, 2)}</span>
          </>
        ) : null}
      </div>
      {ticked ? <p className="mt-1 text-xs text-muted-foreground">
        {locked ? t("serviceTaxPaid") : rates.length > 1 ? t("serviceTaxMixed")
          : kind === "percent" ? t("serviceTaxHint") : t(units.length > 1 ? "serviceTaxFlatHintEach" : "serviceTaxFlatHint")}
      </p> : null}
    </div>
  );
}
