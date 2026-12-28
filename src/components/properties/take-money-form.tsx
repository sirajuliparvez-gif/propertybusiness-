"use client";

import { useRef, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Plus, Printer, X } from "lucide-react";
import { toast } from "sonner";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, PaymentMethodPicker, type PaymentMethod } from "@/components/properties/payment-method-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import { recordCombinedRentPayment } from "@/lib/actions/combined-rent";
import type { CombinedDueLine } from "@/lib/combined-rent-data";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { formatTaka, monthLabel } from "@/lib/format";
import { receiptAttempt, type ReceiptAttempt } from "@/lib/receipt-request";
import { fillParts, placeExtra, REFERENCE_MAX, spreadReceived } from "@/lib/take-money";
import { cn } from "@/lib/utils";

const keyOf = (line: CombinedDueLine) => line.billId ?? `${line.leaseId}|${line.month}`;
const readCents = (value: string) => (/^\d+(\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 100) : NaN);
// Which way is offered next when money comes in more than one way.
const LIKELY_WAYS: PaymentMethod[] = ["CASH", "BKASH", "BANK", "NAGAD", "BANK_CHECK"];
const referenceHint = (method: PaymentMethod) =>
  method === "BKASH" || method === "NAGAD" ? "takeFormTrxId" : method === "BANK_CHECK" ? "takeFormChequeNo" : method === "BANK" ? "takeFormSlipNo" : "takeFormOtherNo";
const sumOf = (lines: { remainingCents: number }[]) => lines.reduce((sum, line) => sum + line.remainingCents, 0);

// The one form for taking money: every month and bill still owed in one list, one amount, one
// button. Rent ahead of time is added to the same list. Which month the money goes to is worked
// out here, oldest first, and shown on each line; it can also be typed by hand.
export function TakeMoneyForm({ leaseId, month, lines, advance, embedded = false, unprinted = false }: {
  leaseId: string; month: string; lines: CombinedDueLine[]; advance: CombinedDueLine[]; embedded?: boolean;
  // This month's bill has not been printed yet: said on the form, with a button to print it first.
  unprinted?: boolean;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const today = dhakaTodayISO();
  const thisMonth = today.slice(0, 7);
  const money = (cents: number) => formatTaka(cents / 100, 2);
  const [date, setDate] = useState(today);
  // How the money came. One way as a rule; with more, each has its own amount and the one left
  // empty takes the rest.
  const [ways, setWays] = useState<{ id: number; method: PaymentMethod; amount: string; reference: string }[]>(
    [{ id: 0, method: "CASH", amount: "", reference: "" }]);
  const nextWay = useRef(1);
  const [advanceCount, setAdvanceCount] = useState(0);
  const [skipped, setSkipped] = useState<string[]>([]);
  // What was typed as the amount received; null means "all that is ticked".
  const [typed, setTyped] = useState<string | null>(null);
  // Amounts typed line by line; null while the form shares the money out itself.
  const [byHand, setByHand] = useState<Record<string, string> | null>(null);
  const request = useRef<ReceiptAttempt | null>(null);

  const advanceMonths = [...new Set(advance.map((line) => line.month))];
  const shown = [...lines, ...advance.filter((line) => advanceMonths.indexOf(line.month) < advanceCount)]
    .map((line) => ({ ...line, key: keyOf(line) }));
  const later = advance.filter((line) => advanceMonths.indexOf(line.month) >= advanceCount).map((line) => ({ ...line, key: keyOf(line) }));
  const nextMonth = advanceMonths[advanceCount];
  const chosen = shown.filter((line) => !skipped.includes(line.key));
  const unticked = shown.filter((line) => skipped.includes(line.key));
  const chosenCents = sumOf(chosen);
  const handCents = (key: string, fallback: number) => byHand?.[key] === undefined ? fallback : byHand[key] === "" ? 0 : readCents(byHand[key]);

  const receivedCents = byHand
    ? chosen.reduce((sum, line) => sum + handCents(line.key, line.remainingCents), 0)
    : typed == null ? chosenCents : readCents(typed);
  const { paid, leftCents: extraCents } = byHand
    ? { paid: new Map(chosen.map((line) => [line.key, handCents(line.key, line.remainingCents)])), leftCents: 0 }
    : spreadReceived(chosen, Number.isFinite(receivedCents) ? receivedCents : 0);
  const handValid = !byHand || chosen.every((line) => {
    const cents = paid.get(line.key)!;
    return Number.isFinite(cents) && cents <= line.remainingCents;
  });
  const extraPlan = extraCents > 0 ? placeExtra(extraCents, unticked, later) : [];
  const split = ways.length > 1;
  const parts = fillParts(split ? ways.map((way) => way.amount) : [""], Number.isFinite(receivedCents) ? receivedCents : 0);
  const setWay = (id: number, change: Partial<(typeof ways)[number]>) =>
    setWays((list) => list.map((way) => way.id === id ? { ...way, ...change } : way));
  const addWay = () => setWays((list) => [...list, {
    id: nextWay.current++, amount: "", reference: "",
    method: LIKELY_WAYS.find((method) => !list.some((way) => way.method === method)) ?? "OTHER",
  }]);
  // Taking one away while two are left goes back to the plain form.
  const removeWay = (id: number) => setWays((list) => {
    const rest = list.filter((way) => way.id !== id);
    return rest.length === 1 ? [{ ...rest[0], amount: "" }] : rest;
  });
  const ready = parts.ready && receivedCents > 0 && extraCents === 0 && handValid && Boolean(date) && date <= today;
  const stillOwedCents = Math.max(0, sumOf(lines) - lines.reduce((sum, line) => sum + (paid.get(keyOf(line)) || 0), 0));

  // Shortcuts, shown only when there is a real choice: everything owed, or just this month's bill.
  const billKeys = lines.filter((line) => line.ticked).map(keyOf);
  const billCents = sumOf(lines.filter((line) => line.ticked));
  const hasChoice = billKeys.length > 0 && billKeys.length < lines.length;
  const onlyBill = hasChoice && lines.every((line) => skipped.includes(keyOf(line)) !== billKeys.includes(keyOf(line)));
  const everything = lines.every((line) => !skipped.includes(keyOf(line)));
  const pick = (skip: string[]) => { setSkipped(skip); setTyped(null); setByHand(null); };

  const charges = {
    ELECTRICITY: t("utilityTypeElectricity"), GAS: t("utilityTypeGas"), WATER: t("utilityTypeWater"),
    WASTE: t("utilityTypeWaste"), SECURITY: t("utilityTypeSecurity"), SERVICE_TAX: t("utilityTypeServiceTax"), OTHER: t("cashMemoOtherCharges"),
  };
  const severalUnits = new Set([...lines, ...advance].map((line) => line.leaseId)).size > 1;
  const nameOf = (line: CombinedDueLine) => [
    `${monthLabel(line.month, locale)} · ${line.type ? charges[line.type] : t("invoiceRentLabel")}`, line.meterName,
  ].filter(Boolean).join(" · ");

  // Puts money over the ticked dues where the note says it will go.
  function acceptExtra() {
    if (!extraPlan?.length) return;
    const months = extraPlan.filter((row) => later.some((line) => line.key === row.key)).map((row) => row.month);
    const lastIndex = Math.max(-1, ...months.map((value) => advanceMonths.indexOf(value)));
    setSkipped((list) => list.filter((key) => !extraPlan.some((row) => row.key === key)));
    if (lastIndex >= 0) setAdvanceCount(lastIndex + 1);
  }

  function printFirst() {
    if (embedded) window.parent.postMessage("take-money-print", window.location.origin);
    else router.push(`/rent/${leaseId}/invoice?month=${thisMonth}&print=1`);
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || isPending) return;
        const data = new FormData();
        data.set("tenantLeaseId", leaseId);
        if (embedded) data.set("embed", "1");
        data.set("month", month);
        data.set("date", date);
        data.set("payments", JSON.stringify(ways.map((way, index) => ({
          method: way.method, amount: (parts.cents[index]! / 100).toFixed(2),
          reference: way.method === "CASH" ? undefined : way.reference.trim() || undefined,
        }))));
        data.set("selection", JSON.stringify(chosen.filter((line) => paid.get(line.key)! > 0).map((line) => ({
          leaseId: line.leaseId, month: line.month, billId: line.billId,
          amount: (paid.get(line.key)! / 100).toFixed(2), remainingCents: line.remainingCents,
        }))));
        request.current = receiptAttempt(data, request.current);
        data.set("receiptRequestId", request.current.id);
        startTransition(async () => {
          try {
            const result = await recordCombinedRentPayment(data);
            if (result?.reason === "changed") {
              toast.error(t("togetherChanged"));
              router.refresh();
            } else if (result?.reason === "invalid") {
              toast.error(t("togetherInvalid"));
            }
          } catch (error) {
            if (error && typeof error === "object" && "digest" in error) throw error;
            toast.error(t("receiptRetrySame"));
          }
        });
      }}
    >
      {unprinted ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
          <span>{t("takenThisMonthUnprinted")}</span>
          <Button type="button" size="sm" variant="outline" onClick={printFirst}><Printer className="size-4" />{t("receiveUnprintedPrint")}</Button>
        </div>
      ) : null}

      <section className="grid gap-2">
        <h2 className="text-sm font-semibold">{t("takeFormWhat")}</h2>
        {hasChoice ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant={everything ? "default" : "outline"} aria-pressed={everything} onClick={() => pick([])}>
              {t("takeFormAll", { amount: money(sumOf(lines)) })}
            </Button>
            <Button type="button" size="sm" variant={onlyBill ? "default" : "outline"} aria-pressed={onlyBill}
              onClick={() => { setAdvanceCount(0); pick(lines.map(keyOf).filter((key) => !billKeys.includes(key))); }}>
              {t("takeFormOnlyMonth", { month: monthLabel(month || thisMonth, locale), amount: money(billCents) })}
            </Button>
          </div>
        ) : null}
        {shown.length ? (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {shown.map((line) => {
              const on = !skipped.includes(line.key);
              const cents = paid.get(line.key) ?? 0;
              const short = on && Number.isFinite(cents) && cents < line.remainingCents;
              return (
                <li key={line.key} className={cn("flex items-center gap-3 px-3 py-2.5", !on && "bg-muted/40 text-muted-foreground")}>
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                    <Checkbox className="size-5" checked={on}
                      onCheckedChange={(checked) => pick(checked ? skipped.filter((key) => key !== line.key) : [...skipped, line.key])} />
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                        {nameOf(line)}
                        {line.month < thisMonth ? <Badge variant="destructive">{t("takeFormOld")}</Badge>
                          : line.month > thisMonth ? <Badge variant="secondary">{t("multiMonthAdvance")}</Badge> : null}
                      </span>
                      {severalUnits ? (
                        <span className="block text-xs text-muted-foreground">
                          {t("unit")} {line.unitLabel}{line.leftShop ? ` · ${t("takeFormLeftShop")}` : ""}
                        </span>
                      ) : null}
                    </span>
                  </label>
                  {byHand && on ? (
                    <Input type="number" inputMode="decimal" step="0.01" min="0" max={line.remainingCents / 100} aria-label={nameOf(line)}
                      aria-invalid={!(cents <= line.remainingCents)} value={byHand[line.key] ?? String(line.remainingCents / 100)}
                      onChange={(event) => setByHand({ ...byHand, [line.key]: event.target.value })} className="h-9 w-28 text-right font-mono" />
                  ) : (
                    <span className="text-right tabular-nums">
                      <span className="block font-semibold">{money(line.remainingCents)}</span>
                      {short ? <span className="block text-xs font-medium text-destructive">
                        {cents > 0 ? t("takeFormPartly", { paid: money(cents), left: money(line.remainingCents - cents) }) : t("takeFormStays")}
                      </span> : null}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : <p className="rounded-xl border px-3 py-4 text-center text-sm text-muted-foreground">{t("togetherNoDue")}</p>}
        {nextMonth ? (
          <Button type="button" variant="ghost" size="sm" className="justify-self-start" onClick={() => { setAdvanceCount(advanceCount + 1); setTyped(null); }}>
            <Plus className="size-4" />{t("takeFormAddMonth", { month: monthLabel(nextMonth, locale) })}
          </Button>
        ) : null}
      </section>

      {!byHand && shown.length ? (
        <section className="grid gap-1.5">
          <label htmlFor="take-money-amount" className="text-sm font-semibold">{t("takeFormReceived")}</label>
          <div className="flex items-center gap-2">
            <span className="text-2xl font-semibold" aria-hidden="true">৳</span>
            <Input id="take-money-amount" type="number" inputMode="decimal" step="0.01" min="0.01" required
              value={typed ?? String(chosenCents / 100)} onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setTyped(event.target.value)} className="h-12 text-2xl font-semibold tabular-nums md:text-2xl" />
          </div>
          <p className="text-xs text-muted-foreground">{t("takeFormReceivedHint")}</p>
        </section>
      ) : null}

      {extraCents > 0 ? (
        <div role="status" className="grid gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2.5 text-sm">
          <p className="font-semibold">{t("takeFormExtra", { amount: money(extraCents) })}</p>
          {extraPlan ? <>
            <ul className="grid gap-1">{extraPlan.map((row) => {
              const line = [...unticked, ...later].find((item) => item.key === row.key)!;
              return <li key={row.key} className="flex justify-between gap-2"><span>{nameOf(line)}</span><span className="tabular-nums">{money(row.cents)}</span></li>;
            })}</ul>
            <Button type="button" size="sm" className="justify-self-start" onClick={acceptExtra}>{t("takeFormExtraAccept")}</Button>
          </> : <p className="text-destructive">{t("overpayNoRoom", { amount: money(extraCents) })}</p>}
        </div>
      ) : null}

      {split ? (
        <section className="grid gap-2" aria-labelledby="take-money-ways">
          <h2 id="take-money-ways" className="text-sm font-semibold">{t("takeFormWays")}</h2>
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
              <span>{t(parts.differenceCents > 0 ? "takeFormWaysOver" : "takeFormWaysUnder", { amount: money(Math.abs(parts.differenceCents)), total: money(receivedCents) })}</span>
              {!byHand && ways.every((way) => way.amount !== "") ? (
                <Button type="button" size="sm" variant="outline" onClick={() => setTyped(String((receivedCents + parts.differenceCents) / 100))}>
                  {t("takeFormWaysUse", { amount: money(receivedCents + parts.differenceCents) })}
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
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t("paymentDate")}
          <Input type="date" max={today} value={date} onChange={(event) => setDate(event.target.value)} required className="w-44" />
        </label>
        {chosen.length > 1 ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => {
            // Starts from the split on screen, so only the lines that differ need typing.
            setByHand(byHand ? null : Object.fromEntries(chosen.map((line) => [line.key, String((paid.get(line.key) ?? 0) / 100)])));
            setTyped(null);
          }}>{t(byHand ? "takeFormAuto" : "takeFormByHand")}</Button>
        ) : null}
      </div>

      <div className="sticky bottom-0 z-10 -mx-1 grid gap-1.5 border-t bg-background px-1 py-2">
        {stillOwedCents > 0 && receivedCents > 0 ? (
          <p className="flex justify-between text-sm"><span>{t("takeFormAfter")}</span><strong className="tabular-nums text-destructive">{money(stillOwedCents)}</strong></p>
        ) : null}
        <Button type="submit" size="lg" className="h-12 w-full text-base" disabled={!ready || isPending}>
          {t("togetherSave", { amount: money(Number.isFinite(receivedCents) ? receivedCents : 0) })}
        </Button>
      </div>
    </form>
  );
}
