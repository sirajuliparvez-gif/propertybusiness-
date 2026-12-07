"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Printer, Wallet } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { formatDate, monthLabel } from "@/lib/format";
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
export function TakeMoneyButton({ leaseId, month, together = false, label, rowContent, iconOnly = false, primary = false, startOpen = false }: {
  leaseId: string; month: string; together?: boolean;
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
    receiveOnly={{ label, rowContent, iconOnly, primary, startOpen }} />;
}

export function RentBillRowActions({ leaseId, month, revision, scoped, arrearsOnly = false, together = false, ready = false, due = false, className, receiveOnly }: {
  leaseId: string; month: string; revision: number; scoped: boolean;
  // Only a "print bill for the earlier dues" button, used on the arrears page.
  arrearsOnly?: boolean;
  // The row stands for several units of one tenant: one bill and one collection for all of them.
  together?: boolean;
  // Someone has prepared this bill and it is waiting to be printed.
  ready?: boolean;
  // Rent of this row is still owed; with an unprinted bill, receiving asks first.
  due?: boolean;
  className?: string;
  // Only the "take money" button (see TakeMoneyButton).
  receiveOnly?: { label?: string; rowContent?: ReactNode; iconOnly?: boolean; primary?: boolean; startOpen?: boolean };
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const router = useRouter();
  const [popup, setPopup] = useState<BillPopup | null>(receiveOnly?.startOpen ? "receive" : null);
  const frame = useRef<HTMLIFrameElement>(null);
  const dirty = useRef(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const query = new URLSearchParams({ month, embed: "1", ...(scoped ? { tenant: "1" } : {}) });
  if (popup === "print" || popup === "receive") query.set(popup, "1");
  if (arrearsOnly) query.set("arrears", "1");
  const href = !together ? `/rent/${leaseId}/invoice?${query}`
    : popup === "receive" ? `/rent/together/${leaseId}?month=${month}&embed=1` : `/rent/together/${leaseId}/bill?month=${month}&embed=1`;
  const title = arrearsOnly ? t("rentBillPrintArrears") : popup === "receive" ? t("rentBillReceive")
    : popup === "printed" ? t("rentBillView") : t(ready ? "rentBillReadyPrint" : revision ? "rentBillCorrection" : "invoicePrintBill");
  // One button stands out: the next step. Print the bill, then receive the rent.
  // Receiving stays available all along, for a tenant who pays without a bill, but for this month's
  // rent it first says the bill has not been printed. Earlier months are collected as they come.
  const unprinted = due && (!revision || ready) && month === dhakaTodayISO().slice(0, 7);
  const receiveVariant = revision && !ready ? "default" : "outline";
  const [askUnprinted, setAskUnprinted] = useState(false);

  useEffect(() => {
    if (!popup) return;
    function handleMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === "rent-bill-dirty") dirty.current = event.data.dirty === true;
      if (event.data === "rent-bill-printed") toast.success(t("rentBillPrintedSaved"));
      if (event.data === "rent-bill-print-saved" || event.data === "rent-bill-printed") {
        dirty.current = false;
        setPopup(null);
        router.refresh();
      }
      if (event.data === "rent-bill-print-cancelled") {
        if (dirty.current) setConfirmClose(true);
        else setPopup(null);
      }
    }
    const warn = (event: BeforeUnloadEvent) => { if (dirty.current) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("message", handleMessage);
    return () => { window.removeEventListener("message", handleMessage); window.removeEventListener("beforeunload", warn); };
  }, [popup, router, t]);

  const dialogs = (
    <>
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
        dirty.current = false;
        setPopup(null);
        router.refresh();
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
              dirty.current = false; setConfirmClose(false); setPopup(null); router.refresh();
            }}>{t("invoiceDiscardAndClose")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );

  if (receiveOnly) {
    const label = receiveOnly.label ?? t("rentBillReceive");
    if (receiveOnly.startOpen) return dialogs;
    return (
      <>
        {receiveOnly.rowContent ? (
          <button type="button" aria-label={label} onClick={() => setPopup("receive")}
            className="flex w-full items-center gap-3 py-2.5 text-left transition-colors">
            {receiveOnly.rowContent}
          </button>
        ) : (
          <Button type="button" size={receiveOnly.iconOnly ? "icon-sm" : receiveOnly.primary ? "default" : "sm"}
            variant={receiveOnly.primary ? "default" : "outline"} title={receiveOnly.iconOnly ? label : undefined}
            onClick={() => setPopup("receive")}>
            <Wallet className="size-3.5" />
            {receiveOnly.iconOnly ? <span className="sr-only">{label}</span> : label}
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
        <Button type="button" size="sm" className="bg-success font-semibold text-background hover:bg-success/90" onClick={() => setPopup("print")}>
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
        <Button type="button" size="sm" variant={receiveVariant}
          onClick={() => (unprinted ? setAskUnprinted(true) : setPopup("receive"))}>
          {t("rentBillReceive")}
        </Button>
      )}
      {dialogs}
    </div>
  );
}
