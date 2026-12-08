"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Printer, Wallet } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dhakaNow, dhakaTodayISO } from "@/lib/dhaka-time";
import { isPaidFor, nextToTake, rentTakenQuestion, type RentTaken } from "@/lib/rent-paid-through";
import { isMonthPastDue, RENT_DUE_DAY } from "@/lib/rent-ledger";
import { formatDate, formatTaka, monthLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

type BillPopup = "print" | "receive" | "printed";

export function RentBillDates({ lastPrintedAt, lastReceivedAt, readyAt = null, readyMonth }: {
  readyAt?: Date | null;
  // The month the ready bill is for, said on its label.
  readyMonth?: string;
  lastPrintedAt: Date | null;
  lastReceivedAt: Date | null;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();

  // Only what has happened, side by side: a row with nothing yet shows nothing.
  const items = [
    readyAt ? { label: readyMonth ? t("rentBillReadyFor", { month: monthLabel(readyMonth, locale) }) : t("rentBillReady"), date: readyAt, strong: true } : null,
    lastPrintedAt ? { label: t("rentBillLastPrintDate"), date: lastPrintedAt, strong: false } : null,
    lastReceivedAt ? { label: t("rentBillLastReceivedDate"), date: lastReceivedAt, strong: false } : null,
  ].flatMap((item) => (item ? [item] : []));
  if (!items.length) return null;
  return (
    <dl className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
      {items.map((item) => (
        <div key={item.label} className={cn("flex gap-1 whitespace-nowrap", item.strong && "font-semibold text-success")}>
          <dt className={item.strong ? undefined : "text-muted-foreground"}>{item.label}:</dt>
          <dd>{formatDate(item.date, locale)}</dd>
        </div>
      ))}
    </dl>
  );
}

// The one "টাকা নিন" (take money) form, opened from anywhere: the same popup as on the Rent page.
export function TakeMoneyButton({ leaseId, month, together = false, label, rowContent, iconOnly = false, primary = false, startOpen = false, paidThrough = null, rentTakenThisMonth }: {
  leaseId: string; month: string; together?: boolean;
  // Rent that came in this month (getRentTakenThisMonth), to ask before taking a second month's.
  rentTakenThisMonth?: RentTaken[];
  // The month up to which everything is already paid (getRentPaidThrough), if it is.
  paidThrough?: string | null;
  // Opens the money form at once with no button of its own (the menu's "take money" search).
  startOpen?: boolean;
  // Said on the button, or to screen readers when the button is a whole row or an icon.
  label?: string;
  // The whole row becomes the button (dashboard lists).
  rowContent?: ReactNode;
  iconOnly?: boolean;
  // A full-size filled button: the main action of a page.
  primary?: boolean;
}) {
  return <RentBillRowActions leaseId={leaseId} month={month} revision={0} scoped={false} together={together}
    paidThrough={paidThrough} rentTakenThisMonth={rentTakenThisMonth} receiveOnly={{ label, rowContent, iconOnly, primary, startOpen }} />;
}

export function RentBillRowActions({ leaseId, month, revision, scoped, arrearsOnly = false, together = false, ready = false, due = false, paidThrough = null, rentTakenThisMonth, className, receiveOnly }: {
  leaseId: string; month: string; revision: number; scoped: boolean;
  // Only a "print bill for the earlier dues" button, used on the arrears page.
  arrearsOnly?: boolean;
  // The row stands for several units of one tenant: one bill and one collection for all of them.
  together?: boolean;
  // Someone has prepared this bill and it is waiting to be printed.
  ready?: boolean;
  // Rent of this row is still owed; with an unprinted bill, receiving asks first.
  due?: boolean;
  // Everything is paid up to this month: the money button turns grey and asks before opening.
  paidThrough?: string | null;
  // Rent payments that arrived in this calendar month, for any month (getRentReceipts). Taking
  // this month's rent after an earlier month's came in this same month asks first.
  rentTakenThisMonth?: RentTaken[];
  className?: string;
  // Only the "take money" button (see TakeMoneyButton).
  receiveOnly?: { label?: string; rowContent?: ReactNode; iconOnly?: boolean; primary?: boolean; startOpen?: boolean };
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const router = useRouter();
  const thisMonth = dhakaTodayISO().slice(0, 7);
  // The month the page's figures were worked out in. A page left open into a new month reloads
  // them before taking money, so the questions below go by the new month.
  const [loadedMonth, setLoadedMonth] = useState(thisMonth);
  const done = isPaidFor(paidThrough, month);
  const doneMonth = paidThrough ? monthLabel(paidThrough, locale) : "";
  const doneTip = t("takeMoneyDoneTip", { month: doneMonth });
  // Everything here is paid: the next month owed, or else the next month's rent in advance.
  const next = done && paidThrough ? nextToTake(paidThrough, thisMonth, (m) => isMonthPastDue(m, RENT_DUE_DAY, dhakaNow())) : null;
  // This month's rent, right after last month's came in this same month: asked about first.
  const takenBefore = done ? [] : rentTakenQuestion({ month, thisMonth, paidThrough, receipts: rentTakenThisMonth ?? [] });
  // Opened straight from the menu's search: the same questions come first.
  const [askDone, setAskDone] = useState(!!receiveOnly?.startOpen && done);
  const [askTaken, setAskTaken] = useState(!!receiveOnly?.startOpen && !done && takenBefore.length > 0);
  const [popup, setPopup] = useState<BillPopup | null>(receiveOnly?.startOpen && !done && !takenBefore.length ? "receive" : null);
  // Set when the form is opened for another month than the row's: the next month owed, or rent in
  // advance. The together form takes any month up to 36 ahead.
  const [formMonth, setFormMonth] = useState<string | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const dirty = useRef(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const query = new URLSearchParams({ month, embed: "1", ...(scoped ? { tenant: "1" } : {}) });
  if (popup === "print" || popup === "receive") query.set(popup, "1");
  if (arrearsOnly) query.set("arrears", "1");
  const href = popup === "receive" && formMonth ? `/rent/together/${leaseId}?month=${formMonth}&embed=1`
    : !together ? `/rent/${leaseId}/invoice?${query}`
    : popup === "receive" ? `/rent/together/${leaseId}?month=${month}&embed=1` : `/rent/together/${leaseId}/bill?month=${month}&embed=1`;
  const title = arrearsOnly ? t("rentBillPrintArrears") : popup === "receive" ? t("rentBillReceive")
    : popup === "printed" ? t("rentBillView") : t(ready ? "rentBillReadyPrint" : revision ? "rentBillCorrection" : "invoicePrintBill");
  // One button stands out: the next step. Print the bill, then receive the rent.
  // Receiving stays available all along, for a tenant who pays without a bill, but for this month's
  // rent it first says the bill has not been printed. Earlier months are collected as they come.
  const unprinted = due && (!revision || ready) && month === thisMonth;
  const receiveVariant = revision && !ready ? "default" : "outline";
  const [askUnprinted, setAskUnprinted] = useState(false);
  // At most one question before the form: "already taken" (which also says when the bill is not
  // printed), or else "not printed".
  const openReceive = () => {
    const nowMonth = dhakaTodayISO().slice(0, 7);
    if (nowMonth !== loadedMonth) {
      setLoadedMonth(nowMonth);
      toast.info(t("monthChangedReloaded"));
      router.refresh();
      return;
    }
    setFormMonth(null);
    if (done) setAskDone(true);
    else if (takenBefore.length) setAskTaken(true);
    else if (unprinted) setAskUnprinted(true);
    else setPopup("receive");
  };
  const closePopup = () => { dirty.current = false; setPopup(null); setFormMonth(null); router.refresh(); };
  // Nothing left to collect: the button goes grey, with a tick instead of the wallet.
  const doneStyle = "border-transparent bg-muted text-muted-foreground hover:bg-muted/70 hover:text-foreground";

  useEffect(() => {
    if (!popup) return;
    function handleMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === "rent-bill-dirty") dirty.current = event.data.dirty === true;
      if (event.data === "rent-bill-printed") toast.success(t("rentBillPrintedSaved"));
      if (event.data === "rent-bill-print-saved" || event.data === "rent-bill-printed") {
        dirty.current = false;
        setPopup(null);
        setFormMonth(null);
        router.refresh();
      }
      if (event.data === "rent-bill-print-cancelled") {
        if (dirty.current) setConfirmClose(true);
        else { setPopup(null); setFormMonth(null); }
      }
    }
    const warn = (event: BeforeUnloadEvent) => { if (dirty.current) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("message", handleMessage);
    return () => { window.removeEventListener("message", handleMessage); window.removeEventListener("beforeunload", warn); };
  }, [popup, router, t]);

  const dialogs = (
    <>
      <Dialog open={askDone} onOpenChange={setAskDone}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{t("takeMoneyDoneTitle")}</DialogTitle></DialogHeader>
          <p className="text-sm">{t("takeMoneyDoneBody", { month: doneMonth })}</p>
          {next?.late ? (
            <p className="text-sm font-medium text-destructive">{t("takeMoneyDoneLater", { month: monthLabel(next.month, locale) })}</p>
          ) : next?.owed ? (
            <p className="text-sm text-muted-foreground">
              {t("takeMoneyDoneNext", { month: monthLabel(next.month, locale), day: RENT_DUE_DAY })}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">{t("takeMoneyDoneAsk")}</p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {next ? (
              <Button variant="outline" onClick={() => { setAskDone(false); setFormMonth(next.month); setPopup("receive"); }}>
                {t(next.owed ? "takeMoneyDoneTakeMonth" : "takeMoneyDoneAdvance", { month: monthLabel(next.month, locale) })}
              </Button>
            ) : null}
            <Button onClick={() => setAskDone(false)}>{t("takeMoneyDoneCancel")}</Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={askTaken} onOpenChange={setAskTaken}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{t("takenThisMonthTitle")}</DialogTitle></DialogHeader>
          <ul className="space-y-1 text-sm">
            {takenBefore.map((taken) => (
              <li key={taken.forMonth}>
                {t("takenThisMonthLine", { date: formatDate(taken.paidOn, locale), month: monthLabel(taken.forMonth, locale), amount: formatTaka(taken.amount) })}
              </li>
            ))}
          </ul>
          {unprinted ? <p className="text-sm text-muted-foreground">{t("takenThisMonthUnprinted")}</p> : null}
          <p className="text-sm font-medium">{t("takenThisMonthAsk", { month: monthLabel(month, locale) })}</p>
          <div className="flex flex-wrap justify-end gap-2">
            {unprinted ? (
              <Button variant="outline" onClick={() => { setAskTaken(false); setPopup("print"); }}>
                <Printer className="size-4" />{t("receiveUnprintedPrint")}
              </Button>
            ) : null}
            <Button variant="outline" onClick={() => { setAskTaken(false); setPopup("receive"); }}>
              {t("takenThisMonthYes", { month: monthLabel(month, locale) })}
            </Button>
            <Button onClick={() => setAskTaken(false)}>{t("takeMoneyDoneCancel")}</Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={askUnprinted} onOpenChange={setAskUnprinted}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{t("receiveUnprintedTitle")}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{t("receiveUnprintedBody")}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => { setAskUnprinted(false); setPopup("receive"); }}>
              {t("receiveUnprintedAnyway")}
            </Button>
            <Button onClick={() => { setAskUnprinted(false); setPopup("print"); }}>
              <Printer className="size-4" />{t("receiveUnprintedPrint")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={popup != null} onOpenChange={(open) => {
        if (open) return;
        if (dirty.current) { setConfirmClose(true); return; }
        closePopup();
      }}>
        <DialogContent className={popup === "receive" ? "gap-2 p-3 sm:max-w-2xl sm:p-4" : "gap-2 p-3 sm:max-w-6xl sm:p-4"}>
          <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
          {popup ? <iframe ref={frame} src={`/${locale}${href}`} title={title} className={popup === "receive" ? "h-[min(80dvh,44rem)] w-full rounded-lg border" : "h-[calc(100dvh-6rem)] w-full rounded-lg border"} /> : null}
        </DialogContent>
      </Dialog>
      <Dialog open={confirmClose} onOpenChange={setConfirmClose}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{t("invoiceUnsavedTitle")}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{t("invoiceDiscardDraft")}</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmClose(false)}>{t("cancel")}</Button>
            <Button variant="destructive" onClick={() => {
              setConfirmClose(false); closePopup();
            }}>{t("invoiceDiscardAndClose")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );

  if (receiveOnly) {
    // Paid up: the button says so in words too, for touch screens and screen readers, where the
    // grey colour and the hover tip are not seen.
    const label = done ? t("takeMoneyDoneShort") : receiveOnly.label ?? t("rentBillReceive");
    if (receiveOnly.startOpen) return dialogs;
    return (
      <>
        {receiveOnly.rowContent ? (
          <button type="button" aria-label={done ? doneTip : label} onClick={openReceive}
            className="flex w-full items-center gap-3 py-2.5 text-left transition-colors">
            {receiveOnly.rowContent}
          </button>
        ) : (
          <Button type="button" size={receiveOnly.iconOnly ? "icon-sm" : receiveOnly.primary ? "default" : "sm"}
            variant={receiveOnly.primary && !done ? "default" : "outline"} className={done ? doneStyle : undefined}
            title={done ? doneTip : receiveOnly.iconOnly ? label : undefined}
            onClick={openReceive}>
            {done ? <Check className="size-3.5" /> : <Wallet className="size-3.5" />}
            {receiveOnly.iconOnly ? <span className="sr-only">{done ? `${doneTip} · ${receiveOnly.label ?? label}` : label}</span> : label}
          </Button>
        )}
        {dialogs}
      </>
    );
  }

  return (
    <div className={cn("flex flex-wrap items-center justify-end gap-1.5", className)}>
      {arrearsOnly ? (
        <Button type="button" size="sm" variant="outline" onClick={() => setPopup("print")}>
          <Printer className="size-4" />{t("rentBillPrintArrears")}
        </Button>
      ) : ready ? (
        // Green only while there is money to take: a paid-up row's ready bill is a plain button.
        <Button type="button" size="sm" variant={done ? "outline" : "default"}
          className={done ? undefined : "bg-success font-semibold text-background hover:bg-success/90"} onClick={() => setPopup("print")}>
          <Printer className="size-4" />{t("rentBillReadyPrint")}
        </Button>
      ) : revision ? (
        // A printed bill: one button to see it, print it again or correct it.
        <Button type="button" size="sm" variant="ghost" className="text-success" onClick={() => setPopup("printed")}
          title={t("rentBillPrinted")}>
          <Check className="size-4" />{t("rentBillView")}
        </Button>
      ) : (
        <Button type="button" size="sm" onClick={() => setPopup("print")}>
          <Printer className="size-4" />{t("invoicePrintBill")}
        </Button>
      )}
      {arrearsOnly ? null : (
        <Button type="button" size="sm" variant={done ? "outline" : receiveVariant} className={done ? doneStyle : undefined}
          title={done ? doneTip : undefined} onClick={openReceive}>
          {done ? <Check className="size-3.5" /> : null}
          {done ? t("takeMoneyDoneShort") : t("rentBillReceive")}
        </Button>
      )}
      {dialogs}
    </div>
  );
}
