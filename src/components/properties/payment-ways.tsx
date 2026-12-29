"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, X } from "lucide-react";
import { useBillDraft } from "@/components/properties/bill-form-session";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, PaymentMethodPicker, type PaymentMethod } from "@/components/properties/payment-method-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatTaka } from "@/lib/format";
import { fillParts, REFERENCE_MAX } from "@/lib/take-money";
import { cn } from "@/lib/utils";

// Which way is offered next when money comes in more than one way.
const LIKELY_WAYS: PaymentMethod[] = ["CASH", "BKASH", "BANK", "NAGAD", "BANK_CHECK"];
const referenceHint = (method: PaymentMethod) =>
  method === "BKASH" || method === "NAGAD" ? "takeFormTrxId" : method === "BANK_CHECK" ? "takeFormChequeNo" : method === "BANK" ? "takeFormSlipNo" : "takeFormOtherNo";

// How the money came: one way as a rule; with more, each has its own amount and the one left empty
// takes the rest. `posted` is what readPaymentParts reads on the server. With `draftKey` the choice
// is kept while the month is switched inside the rent bill popup.
type Way = { id: number; method: PaymentMethod; amount: string; reference: string };
const FIRST_WAY: Way[] = [{ id: 0, method: "CASH", amount: "", reference: "" }];

export function usePaymentWays(totalCents: number, draftKey?: string) {
  const own = useState(FIRST_WAY);
  const draft = useBillDraft(draftKey ?? "paymentWays", FIRST_WAY);
  const [ways, setWays] = draftKey ? draft : own;
  const split = ways.length > 1;
  const parts = fillParts(split ? ways.map((way) => way.amount) : [""], totalCents);
  const setWay = (id: number, change: Partial<(typeof ways)[number]>) =>
    setWays((list) => list.map((way) => way.id === id ? { ...way, ...change } : way));
  const addWay = () => setWays((list) => [...list, {
    id: Math.max(...list.map((way) => way.id)) + 1, amount: "", reference: "",
    method: LIKELY_WAYS.find((method) => !list.some((way) => way.method === method)) ?? "OTHER",
  }]);
  // Taking one away while two are left goes back to the plain form.
  const removeWay = (id: number) => setWays((list) => {
    const rest = list.filter((way) => way.id !== id);
    return rest.length === 1 ? [{ ...rest[0], amount: "" }] : rest;
  });
  const posted = JSON.stringify(ways.map((way, index) => ({
    method: way.method, amount: ((parts.cents[index] ?? 0) / 100).toFixed(2),
    reference: way.method === "CASH" ? undefined : way.reference.trim() || undefined,
  })));
  return { totalCents, ways, split, parts, ready: parts.ready, setWay, addWay, removeWay, reset: () => setWays(FIRST_WAY), posted };
}

export function PaymentWays({ state, onUseSum }: {
  state: ReturnType<typeof usePaymentWays>;
  // Takes the ways' own sum as the total, where the total can be changed.
  onUseSum?: (cents: number) => void;
}) {
  const t = useTranslations("Properties");
  const id = useId();
  const { totalCents, ways, split, parts, setWay, addWay, removeWay } = state;
  const money = (cents: number) => formatTaka(cents / 100, 2);

  return (
    <>
      {split ? (
        <section className="grid gap-2" aria-labelledby={id}>
          <h2 id={id} className="text-sm font-semibold">{t("takeFormWays")}</h2>
          <ul className="divide-y rounded-xl border bg-card">
            {ways.map((way, index) => {
              const auto = index === parts.autoIndex;
              const name = t(PAYMENT_METHOD_LABELS[way.method]);
              return (
                <li key={way.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                  <select aria-label={t("paymentMethod")} value={way.method} onChange={(event) => setWay(way.id, { method: event.target.value as PaymentMethod })}
                    className="h-10 min-w-0 flex-1 rounded-lg border bg-background px-2 text-sm font-medium">
                    {PAYMENT_METHODS.map((method) => <option key={method} value={method}>{t(PAYMENT_METHOD_LABELS[method])}</option>)}
                  </select>
                  <Input type="number" inputMode="decimal" step="0.01" min="0.01" value={way.amount} aria-label={t("takeFormWayAmount", { method: name })}
                    placeholder={auto ? String(parts.cents[index]! / 100) : "0"} onChange={(event) => setWay(way.id, { amount: event.target.value })}
                    className={cn("h-10 w-32 text-right text-base font-semibold tabular-nums", auto && "border-primary/50 bg-primary/5 placeholder:text-foreground")} />
                  <Button type="button" variant="ghost" size="icon" aria-label={t("takeFormWayRemove", { method: name })} onClick={() => removeWay(way.id)}><X className="size-4" /></Button>
                  {way.method === "CASH" ? null : (
                    <Input value={way.reference} maxLength={REFERENCE_MAX} onChange={(event) => setWay(way.id, { reference: event.target.value })}
                      aria-label={t("takeFormReferenceOf", { method: name })} placeholder={t(referenceHint(way.method))} className="h-9 basis-full" />
                  )}
                </li>
              );
            })}
          </ul>
          {parts.differenceCents !== 0 && ways.every((way) => way.amount !== "") || parts.differenceCents > 0 ? (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm">
              <span>{t(parts.differenceCents > 0 ? "takeFormWaysOver" : "takeFormWaysUnder", { amount: money(Math.abs(parts.differenceCents)), total: money(totalCents) })}</span>
              {onUseSum && ways.every((way) => way.amount !== "") ? (
                <Button type="button" size="sm" variant="outline" onClick={() => onUseSum(totalCents + parts.differenceCents)}>
                  {t("takeFormWaysUse", { amount: money(totalCents + parts.differenceCents) })}
                </Button>
              ) : null}
            </div>
          ) : <p className="text-xs text-muted-foreground">{t("takeFormWaysHint")}</p>}
        </section>
      ) : (
        <div className="grid gap-2">
          <PaymentMethodPicker value={ways[0].method} onChange={(method) => setWay(ways[0].id, { method })} />
          {ways[0].method === "CASH" ? null : (
            <Input value={ways[0].reference} maxLength={REFERENCE_MAX} onChange={(event) => setWay(ways[0].id, { reference: event.target.value })}
              aria-label={t("takeFormReferenceOf", { method: t(PAYMENT_METHOD_LABELS[ways[0].method]) })} placeholder={t(referenceHint(ways[0].method))} />
          )}
        </div>
      )}
      {ways.length < 10 ? (
        <Button type="button" variant="outline" size="sm" className="-mt-2 justify-self-start self-start" onClick={addWay}>
          <Plus className="size-4" />{t("takeFormAddWay")}
        </Button>
      ) : null}
    </>
  );
}
