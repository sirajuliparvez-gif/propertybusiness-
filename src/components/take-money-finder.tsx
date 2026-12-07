"use client";

import { useEffect, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Search, Store } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { TakeMoneyButton } from "@/components/properties/rent-bill-row-actions";
import { findRentPayersAction } from "@/lib/actions";
import { dhakaTodayISO } from "@/lib/dhaka-time";

const OPEN_EVENT = "open-take-money";

// Opens the "take money" search from anywhere: the "+ New task" menu, the phone's "+" or the search box.
export function openTakeMoney() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

type Payer = Awaited<ReturnType<typeof findRentPayersAction>>[number];

// "Take rent" without opening the tenant's page first: type a name, phone or shop number, pick
// the shop, and the usual money form opens. Mounted once, in the app's layout.
export function TakeMoneyFinder() {
  const t = useTranslations("Nav");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [payers, setPayers] = useState<Payer[]>([]);
  const [searched, setSearched] = useState("");
  const [isPending, startTransition] = useTransition();
  // A new key each time, so picking the same shop again opens the form again.
  const [picked, setPicked] = useState<{ leaseId: string; key: number } | null>(null);

  useEffect(() => {
    const show = () => { setQuery(""); setPayers([]); setSearched(""); setOpen(true); };
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!open || !q) return;
    const handle = setTimeout(() => {
      startTransition(async () => {
        const found = await findRentPayersAction(q);
        setPayers(found);
        setSearched(q);
      });
    }, 200);
    return () => clearTimeout(handle);
  }, [query, open]);

  const shown = query.trim() ? payers : [];

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="gap-3 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("quickTakeRent")}</DialogTitle>
          </DialogHeader>
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("takeMoneyPlaceholder")}
              aria-label={t("takeMoneyPlaceholder")} className="h-11 ps-9 text-base" autoComplete="off" />
            {isPending ? <Loader2 className="absolute end-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" /> : null}
          </div>
          {shown.length ? (
            <ul className="max-h-[50dvh] divide-y overflow-y-auto rounded-lg border">
              {shown.map((payer) => (
                <li key={payer.leaseId}>
                  <button type="button" data-testid="take-money-payer"
                    onClick={() => { setOpen(false); setPicked({ leaseId: payer.leaseId, key: Date.now() }); }}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-start transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-success/15 text-success">
                      <Store className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{payer.tenantName}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {[payer.propertyName, t("takeMoneyShop", { unit: payer.unitLabel }), payer.contactInfo].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : query.trim() && searched === query.trim() && !isPending ? (
            <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">{t("takeMoneyNone")}</p>
          ) : null}
        </DialogContent>
      </Dialog>
      {picked ? <TakeMoneyButton key={picked.key} leaseId={picked.leaseId} month={dhakaTodayISO().slice(0, 7)} startOpen /> : null}
    </>
  );
}
