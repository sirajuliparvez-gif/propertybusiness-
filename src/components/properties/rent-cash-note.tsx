"use client";

import { useLocale, useTranslations } from "next-intl";
import type { RentCash } from "@/lib/rent-cash";
import { rentBillNote, rentCashNote } from "@/lib/rent-cash-note";
import { cn } from "@/lib/utils";

export function RentCashNote({ cash, bills, month, className }: { cash: RentCash; bills: number; month: string; className?: string }) {
  const t = useTranslations("Properties");
  const note = rentCashNote(t, cash, month, useLocale());
  const billNote = rentBillNote(t, cash.total, bills);
  return note || billNote ? (
    <div className={cn("text-[11px] text-muted-foreground", className)}>
      {note ? <p>{note}</p> : null}
      {billNote ? <p>{billNote}</p> : null}
    </div>
  ) : null;
}
