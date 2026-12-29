"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowRight, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/properties/form-field";
import { PLACE_ICONS, PLACE_LABELS } from "@/components/properties/money-place-style";
import { useRouter } from "@/i18n/navigation";
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { deleteMoneyTransfer, recordMoneyTransfer, saveMoneyCount, setEntryPlace, type MoneyPlaceResult } from "@/lib/actions/money-places";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { formatTaka } from "@/lib/format";
import { countGap, MONEY_PLACES, parseCount, type MoneyPlace } from "@/lib/money-places";
import { cn } from "@/lib/utils";

const selectClass = "h-10 w-full min-w-0 rounded-lg border bg-background px-2 text-sm font-medium";

// Closes on success, says what is wrong otherwise. The action's own answer brings the page's new amounts.
function useResult(done: string, close?: () => void) {
  const t = useTranslations("Properties");
  return (result: MoneyPlaceResult) => {
    if (!result.ok) {
      toast.error(t(`moneyError_${result.error}`));
      return;
    }
    toast.success(done);
    close?.();
  };
}

function SaveButton({ pending, disabled, children }: { pending: boolean; disabled?: boolean; children: ReactNode }) {
  return <Button type="submit" disabled={pending || disabled}>{pending ? <Loader2 className="size-4 animate-spin" /> : null}{children}</Button>;
}

// Type what is really there now, place by place; beside each box it says how far that is from the app.
export function MoneyCountDialog({ balances, first }: { balances: Record<MoneyPlace, number | null>; first: boolean }) {
  const t = useTranslations("Properties");
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<Partial<Record<MoneyPlace, string>>>({});
  const { isPending, onSubmit } = useSafeSubmit();
  const onResult = useResult(t("moneyCountSaved"), () => setOpen(false));
  const amounts = MONEY_PLACES.map((place) => parseCount(typed[place] ?? ""));
  const ready = amounts.some((amount) => amount != null) && !amounts.includes("invalid");

  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) setTyped({}); }}>
      <DialogTrigger render={<Button size="sm" variant={first ? "default" : "outline"} />}>{t(first ? "moneyCountFirst" : "moneyCount")}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t(first ? "moneyCountFirst" : "moneyCount")}</DialogTitle>
          <DialogDescription>{t("moneyCountHint")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit(saveMoneyCount, onResult)} className="grid gap-3">
          <ul className="divide-y rounded-xl border">
            {MONEY_PLACES.map((place, index) => {
              const Icon = PLACE_ICONS[place];
              const amount = amounts[index];
              const expected = balances[place];
              const gap = typeof amount === "number" ? countGap(amount, expected) : null;
              return (
                <li key={place} className="flex items-center gap-3 px-3 py-2.5">
                  <Icon className="size-4 shrink-0 text-muted-foreground" />
                  <label htmlFor={`count-${place}`} className="min-w-0 flex-1 text-sm font-medium">
                    {t(PLACE_LABELS[place])}
                    {gap != null ? (
                      <span role="status" className={cn("block text-xs font-normal", gap === 0 ? "text-success" : "text-destructive")}>
                        {gap === 0 ? t("moneyCountMatch") : t(gap > 0 ? "moneyCountMore" : "moneyCountLess", { amount: formatTaka(Math.abs(gap)) })}
                      </span>
                    ) : expected != null ? <span className="block text-xs font-normal text-muted-foreground">{t("moneyCountInApp", { amount: formatTaka(expected) })}</span> : null}
                  </label>
                  <Input id={`count-${place}`} name={place} type="number" inputMode="decimal" min={0} step="0.01" placeholder={t("moneyCountBlank")}
                    value={typed[place] ?? ""} onChange={(event) => setTyped((now) => ({ ...now, [place]: event.target.value }))}
                    className="h-10 w-36 text-right text-base font-semibold tabular-nums placeholder:text-xs placeholder:font-normal" />
                </li>
              );
            })}
          </ul>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>{t("cancel")}</DialogClose>
            <SaveButton pending={isPending} disabled={!ready}>{t("save")}</SaveButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// Cash put in the bank, bKash cashed out: neither income nor expense.
// `openNow`: the quick action "cash into the bank" lands here with the form already open.
export function MoneyTransferDialog({ balances, openNow = false }: { balances: Record<MoneyPlace, number | null>; openNow?: boolean }) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const [open, setOpen] = useState(openNow);
  const [from, setFrom] = useState<MoneyPlace>("CASH");
  const [to, setTo] = useState<MoneyPlace>("BANK");
  const [amount, setAmount] = useState("");
  // One id per opening of the form, so a double press records the money once.
  const [requestId, setRequestId] = useState(() => openNow ? crypto.randomUUID() : "");
  const { isPending, onSubmit } = useSafeSubmit();
  const close = () => { setOpen(false); if (openNow) router.replace("/money", { scroll: false }); };
  const onResult = useResult(t("moneyMoveSaved"), close);
  const left = balances[from];
  const tooMuch = left != null && Number(amount) > left;

  // Picking the same place on both sides swaps them instead of leaving a move to nowhere.
  const pick = (side: "from" | "to", place: MoneyPlace) => {
    if (side === "from") { if (place === to) setTo(from); setFrom(place); }
    else { if (place === from) setFrom(to); setTo(place); }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) { close(); return; } setOpen(true); setAmount(""); setRequestId(crypto.randomUUID()); }}>
      <DialogTrigger render={<Button size="sm" variant="outline" />}><ArrowRight className="size-4" />{t("moneyMoveButton")}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("moneyMoveButton")}</DialogTitle>
          <DialogDescription>{t("moneyMoveHint")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit(recordMoneyTransfer, onResult)} className="grid gap-3">
          <input type="hidden" name="requestId" value={requestId} />
          <div className="grid grid-cols-2 gap-3">
            {(["from", "to"] as const).map((side) => (
              <FormField key={side} label={t(side === "from" ? "moneyMoveFrom" : "moneyMoveTo")} htmlFor={`move-${side}`}>
                <select id={`move-${side}`} name={side} value={side === "from" ? from : to} onChange={(event) => pick(side, event.target.value as MoneyPlace)} className={selectClass}>
                  {MONEY_PLACES.map((place) => <option key={place} value={place}>{t(PLACE_LABELS[place])}</option>)}
                </select>
              </FormField>
            ))}
          </div>
          <FormField label={t("amount")} htmlFor="move-amount" required>
            <Input id="move-amount" name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required value={amount}
              onChange={(event) => setAmount(event.target.value)} className="h-11 text-lg font-semibold tabular-nums" />
            {left != null ? (
              <p role="status" className={cn("mt-1 text-xs", tooMuch ? "text-destructive" : "text-muted-foreground")}>
                {t(tooMuch ? "moneyMoveTooMuch" : "moneyMoveLeft", { place: t(PLACE_LABELS[from]), amount: formatTaka(left) })}
              </p>
            ) : null}
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={t("date")} htmlFor="move-date" required>
              <Input id="move-date" name="date" type="date" max={dhakaTodayISO()} defaultValue={dhakaTodayISO()} required />
            </FormField>
            <FormField label={t("moneyMoveNote")} htmlFor="move-notes"><Input id="move-notes" name="notes" maxLength={200} /></FormField>
          </div>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>{t("cancel")}</DialogClose>
            <SaveButton pending={isPending} disabled={!(Number(amount) > 0)}>{t("save")}</SaveButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteTransferButton({ id, detail }: { id: string; detail: string }) {
  const t = useTranslations("Properties");
  const [open, setOpen] = useState(false);
  const { isPending, onSubmit } = useSafeSubmit();
  const onResult = useResult(t("moneyMoveDeleted"), () => setOpen(false));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={`${t("moneyMoveDelete")}: ${detail}`} title={t("moneyMoveDelete")}
        className="text-destructive hover:bg-destructive/10 hover:text-destructive" />}><Trash2 className="size-3.5" /></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("moneyMoveDeleteTitle")}</DialogTitle>
          <DialogDescription>{t("moneyMoveDeleteHint")}</DialogDescription>
        </DialogHeader>
        <p className="rounded-lg bg-muted px-3 py-2 font-semibold tabular-nums">{detail}</p>
        <form onSubmit={onSubmit(deleteMoneyTransfer, onResult)}>
          <input type="hidden" name="id" value={id} />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>{t("cancel")}</DialogClose>
            <Button type="submit" variant="destructive" disabled={isPending}>{isPending ? <Loader2 className="size-4 animate-spin" /> : null}{t("moneyMoveDelete")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// For an entry that never said how the money moved: one press puts it in its place.
export function SetPlaceButtons({ id }: { id: string }) {
  const t = useTranslations("Properties");
  const { isPending, run } = useSafeSubmit();
  const onResult = useResult(t("moneySetSaved"));
  return (
    <div role="group" aria-label={t("moneySetWhere")} className="flex flex-wrap gap-1.5">
      {MONEY_PLACES.map((place) => (
        <Button key={place} type="button" size="sm" variant="outline" disabled={isPending} onClick={() => run(() => {
          const data = new FormData();
          data.set("id", id);
          data.set("place", place);
          return setEntryPlace(data);
        }, onResult)}>{t(PLACE_LABELS[place])}</Button>
      ))}
    </div>
  );
}
