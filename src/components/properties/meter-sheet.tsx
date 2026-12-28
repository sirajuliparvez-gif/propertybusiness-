"use client";

import { useState, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { CheckCircle2, Loader2, Zap } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { addMeterReadings, type MeterReadingInput } from "@/lib/actions/utility-bills";
import { formatTaka } from "@/lib/format";
import { meterLineResult } from "@/lib/meter-sheet";
import type { MeterSheetData } from "@/lib/meter-sheet-data";
import { cn } from "@/lib/utils";

type Draft = { reading?: string; previous?: string; amount?: string };

const COLUMNS = "md:grid-cols-[minmax(0,1.6fr)_7rem_8rem_5rem_8rem]";

// Every shop's meter on one page: only today's reading is typed, the units and the money follow.
export function MeterSheet({ sheet }: { sheet: MeterSheetData }) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const { isPending, run } = useSafeSubmit();
  const [rate, setRate] = useState(sheet.lastRate == null ? "" : String(sheet.lastRate));
  const [billDate, setBillDate] = useState(sheet.billDate);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});

  const change = (key: string, leaseId: string, next: Draft) => {
    setDrafts((all) => ({ ...all, [key]: { ...all[key], ...next } }));
    setFailed((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== leaseId)));
  };

  const lines = sheet.markets.flatMap((market) => market.shops.flatMap((shop) => shop.lines.map((line) => {
    const key = `${shop.leaseId}|${line.meterLabel ?? ""}`;
    const draft = drafts[key] ?? {};
    const reading = draft.reading ?? "";
    const previous = draft.previous ?? (line.previous == null ? "" : String(line.previous));
    return {
      key, shop, line, marketId: market.id, reading, previous,
      ...meterLineResult({ reading, previous, rate, amount: draft.amount || null, fixedAmount: line.meterLabel ? null : shop.fixedAmount }),
      amountTyped: !!draft.amount,
    };
  })));
  const open = lines.filter((line) => !line.line.done);
  const ready = open.filter((line) => line.ready);
  // An unused meter needs no bill, so it does not hold the others back.
  const wrong = open.filter((line) => line.problem && line.problem !== "meterNoUse");
  const total = ready.reduce((sum, line) => sum + Math.round(Number(line.money) * 100), 0) / 100;
  const dateOk = billDate >= sheet.monthStart && billDate <= sheet.monthEnd;

  // Enter goes to the next shop's box, as on a paper list.
  function nextBox(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const boxes = Array.from(document.querySelectorAll<HTMLInputElement>("[data-meter-reading]"));
    boxes[boxes.indexOf(event.currentTarget) + 1]?.focus();
  }

  function save() {
    const rows: MeterReadingInput[] = ready.map((line) => ({
      leaseId: line.shop.leaseId, meterLabel: line.line.meterLabel, reading: line.reading,
      previous: line.previous, amount: String(line.money), atRate: !line.amountTyped && (line.shop.fixedAmount == null || !!line.line.meterLabel),
    }));
    run(() => addMeterReadings({ month: sheet.month, billDate, rate, rows }), (result) => {
      setFailed(Object.fromEntries(result.failed.map((item) => [item.leaseId, item.error])));
      const kept = new Set(result.failed.map((item) => item.leaseId));
      setDrafts((all) => Object.fromEntries(Object.entries(all).filter(([key]) => {
        const sent = ready.some((line) => line.key === key);
        return !sent || kept.has(key.split("|")[0]);
      })));
      if (result.saved) toast.success(t("meterSaved", { count: result.saved }));
      if (result.failed.length) toast.error(t("meterSomeFailed", { count: result.failed.length }));
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 md:max-w-xl">
        <div>
          <Label htmlFor="meter-rate" className="mb-1.5">{t("meterRate")}</Label>
          <Input id="meter-rate" type="number" inputMode="decimal" min={0} step="any" value={rate} onChange={(event) => setRate(event.target.value)} />
          <p className="mt-1 text-xs text-muted-foreground">{t(sheet.lastRate == null ? "meterRateHint" : "meterRateFromLast")}</p>
        </div>
        <div>
          <Label htmlFor="meter-date" className="mb-1.5">{t("billDueDate")}</Label>
          <Input id="meter-date" type="date" min={sheet.monthStart} max={sheet.monthEnd} value={billDate} aria-invalid={!dateOk} onChange={(event) => setBillDate(event.target.value)} />
          {dateOk ? null : <p role="alert" className="mt-1 text-xs font-medium text-destructive">{t("utilityBillInvalidDate")}</p>}
        </div>
      </div>

      {sheet.markets.map((market) => {
        const rows = lines.filter((line) => line.marketId === market.id);
        return (
          <section key={market.id} aria-label={market.name} className="overflow-hidden rounded-xl border bg-card">
            <h2 className="flex flex-wrap items-baseline justify-between gap-2 border-b bg-muted/40 px-4 py-2.5 font-semibold">
              {market.name}
              <span className="text-xs font-normal text-muted-foreground">{t("meterDoneOf", { done: rows.filter((row) => row.line.done).length, total: rows.length })}</span>
            </h2>
            <div aria-hidden="true" className={cn("hidden gap-3 border-b px-4 py-2 text-xs font-medium text-muted-foreground md:grid", COLUMNS)}>
              <span>{t("unit")}</span><span>{t("previousMeterReading")}</span><span>{t("meterNow")}</span><span className="text-right">{t("meterUnits")}</span><span className="text-right">{t("meterMoney")}</span>
            </div>
            <ul className="divide-y">
              {rows.map(({ key, shop, line, reading, previous, units, money, problem }) => {
                const name = `${t("unit")} ${shop.unitLabel}${line.meterLabel ? ` · ${line.meterLabel}` : ""}`;
                const fixed = !line.meterLabel && shop.fixedAmount != null;
                const said = problem ? t(problem) : failed[shop.leaseId] ? t(failed[shop.leaseId]) : null;
                return (
                  <li key={key} className={cn("grid grid-cols-2 items-center gap-x-3 gap-y-2 px-4 py-3", COLUMNS, line.done && "bg-success/5")}>
                    <div className="col-span-2 min-w-0 md:col-span-1">
                      <p className="truncate font-medium">{name}</p>
                      <p className="truncate text-xs text-muted-foreground">{shop.tenantName}{shop.paidByCompany ? ` · ${t("meterCompanyPays")}` : ""}</p>
                    </div>
                    {line.done ? (
                      <p className="col-span-2 flex flex-wrap items-center gap-x-2 text-sm md:col-span-4 md:justify-end">
                        <CheckCircle2 className="size-4 text-success" />
                        {line.done.reading == null ? t("meterDoneNoReading") : t("meterDone", { reading: line.done.reading })}
                        <span className="font-mono font-semibold tabular-nums">{formatTaka(line.done.amount, 2)}</span>
                      </p>
                    ) : (
                      <>
                        <div>
                          <span className="mb-1 block text-xs text-muted-foreground md:hidden">{t("previousMeterReading")}</span>
                          <Input type="number" inputMode="decimal" min={0} step="any" placeholder="—" aria-label={`${name}: ${t("previousMeterReading")}`}
                            value={previous} onChange={(event) => change(key, shop.leaseId, { previous: event.target.value })}
                            className="font-mono text-muted-foreground" />
                        </div>
                        <div>
                          <span className="mb-1 block text-xs font-medium md:hidden">{t("meterNow")}</span>
                          <Input type="number" inputMode="decimal" min={0} step="any" data-meter-reading aria-label={`${name}: ${t("meterNow")}`}
                            aria-invalid={!!problem && problem !== "meterNoUse"} value={reading} onKeyDown={nextBox}
                            onChange={(event) => change(key, shop.leaseId, { reading: event.target.value })}
                            className="border-primary/50 font-mono font-semibold" />
                        </div>
                        <p className="font-mono text-sm tabular-nums md:text-right">
                          <span className="font-sans text-xs text-muted-foreground md:hidden">{t("meterUnits")}: </span>
                          {units == null || units < 0 ? "—" : units}
                        </p>
                        <div>
                          <Input type="number" inputMode="decimal" min={0} step="any" aria-label={`${name}: ${t("meterMoney")}`} placeholder="৳"
                            readOnly={fixed} value={fixed ? shop.fixedAmount! : money}
                            onChange={(event) => change(key, shop.leaseId, { amount: event.target.value })} className="text-right font-mono" />
                          {fixed ? <span className="text-xs text-muted-foreground">{t("meterFixed")}</span> : null}
                        </div>
                        {said ? (
                          <p role="alert" className={cn("col-span-2 text-xs font-medium md:col-span-5", problem === "meterNoUse" ? "text-muted-foreground" : "text-destructive")}>{said}</p>
                        ) : null}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3 shadow-lg md:bottom-3">
        <p className="text-sm">
          {ready.length ? <>{t("meterReady", { count: ready.length })} <span className="font-mono font-semibold tabular-nums">{formatTaka(total, 2)}</span></>
            : <span className="text-muted-foreground">{t(open.length ? "meterTypeFirst" : "meterAllDone")}</span>}
          {wrong.length ? <span className="ms-2 font-medium text-destructive">{t("meterWrong", { count: wrong.length })}</span> : null}
        </p>
        <Button type="button" className="max-sm:w-full" disabled={isPending || !ready.length || !!wrong.length || !dateOk} onClick={save}>
          {isPending ? <Loader2 className="size-4 animate-spin" /> : <Zap className="size-4" />}
          {t("meterMakeBills")}
        </Button>
      </div>
    </div>
  );
}
