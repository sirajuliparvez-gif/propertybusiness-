"use client";

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";

export type VoucherPaper = "A4" | "A5";

// A4 puts the office copy and the payee's copy on one sheet; A5 prints the office copy alone.
// Remembered on this device.
const subscribePaper = (notify: () => void) => { window.addEventListener("voucherPaper", notify); return () => window.removeEventListener("voucherPaper", notify); };
const readPaper = (): VoucherPaper => { try { return localStorage.getItem("voucherPaper") === "A5" ? "A5" : "A4"; } catch { return "A4"; } };

function useVoucherPaper() {
  const paper = useSyncExternalStore(subscribePaper, readPaper, (): VoucherPaper => "A4");
  function choose(next: VoucherPaper) {
    try { localStorage.setItem("voucherPaper", next); } catch { /* not remembered */ }
    window.dispatchEvent(new Event("voucherPaper"));
  }
  return [paper, choose] as const;
}

export function VoucherPaperPicker() {
  const t = useTranslations("Properties");
  const [paper, choose] = useVoucherPaper();
  return (
    <div role="group" aria-label={t("expenseVoucherPaperLabel")} className="flex flex-wrap items-center gap-1 print:hidden">
      <span className="me-1 text-xs text-muted-foreground">{t("expenseVoucherPaperLabel")}:</span>
      {(["A4", "A5"] as const).map((size) => (
        <Button key={size} type="button" size="sm" variant={paper === size ? "default" : "outline"} aria-pressed={paper === size} onClick={() => choose(size)}>
          {t(size === "A4" ? "expenseVoucherPaperA4" : "expenseVoucherPaperA5")}
        </Button>
      ))}
    </div>
  );
}

// One copy on screen; on paper the office copy, plus the payee's copy below a cut line on A4.
// Long bills are shrunk a little so a copy still fits half a sheet.
export function ExpenseVoucherSheet({ lineCount, children }: { lineCount: number; children: ReactNode }) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const [paper] = useVoucherPaper();
  const sheet = useRef<HTMLDivElement>(null);

  // The time it went to the printer, so a reprint can be told apart.
  useEffect(() => {
    function stamp() {
      const when = new Intl.DateTimeFormat(locale === "bn" ? "bn-BD-u-nu-latn" : "en-GB", {
        dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka",
      }).format(new Date());
      sheet.current?.querySelectorAll("[data-printed-at]").forEach((node) => {
        node.textContent = t("expenseVoucherPrintedAt", { time: when });
      });
    }
    window.addEventListener("beforeprint", stamp);
    return () => window.removeEventListener("beforeprint", stamp);
  }, [locale, t]);

  const fit = lineCount >= 12 ? " expense-voucher-copy--fit2" : lineCount >= 8 ? " expense-voucher-copy--fit1" : "";
  // Too many lines for two copies on one sheet: each copy gets its own page.
  const crowded = paper === "A4" && lineCount > 14;
  const copy = (label: string) => (
    <section className={`expense-voucher-copy${fit}`}>
      <p className="expense-voucher-copy-label hidden print:flex">
        <span data-printed-at="" />
        <span>{label}</span>
      </p>
      {children}
    </section>
  );

  return (
    <div ref={sheet}>
      <div className="print:hidden">{children}</div>
      <div data-testid="expense-voucher-print" className={`print-invoice-a4 hidden print:block ${paper === "A5" ? "expense-voucher-a5" : "expense-voucher-a4"}${crowded ? " expense-voucher-crowded" : ""}`}>
        {copy(t("expenseVoucherOfficeCopy"))}
        {paper === "A4" ? (
          <>
            <div className="expense-voucher-cut-line" aria-hidden="true"><Scissors /></div>
            {copy(t("expenseVoucherPayeeCopy"))}
          </>
        ) : null}
      </div>
    </div>
  );
}
