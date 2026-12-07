"use client";

import { Fragment, useSyncExternalStore, type ComponentProps } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Scissors } from "lucide-react";
import { CashMemoHeader, CashMemoReading, CashMemoSignatures, cashMemoClassName } from "@/components/properties/cash-memo";
import { formatTaka, monthLabel, shortMonthLabel } from "@/lib/format";
import { DUES_LISTED_ONE_BY_ONE, groupDues, type ArrearsCandidate, type RentBillPrintRow } from "@/lib/rent-bill-print";

const money = (cents: number) => formatTaka(cents / 100, 2);

export type RentBillPaperSize = "A4" | "A5";

// A4 puts both copies on one sheet; A5 prints one copy per page. Remembered on this device, and
// shared by the one-bill form and the print-all page.
const subscribePaper = (notify: () => void) => { window.addEventListener("rentBillPaper", notify); return () => window.removeEventListener("rentBillPaper", notify); };
const readPaper = () => { try { return localStorage.getItem("rentBillPaper") === "A5" ? "A5" as const : "A4" as const; } catch { return "A4" as const; } };

export function useRentBillPaper() {
  const paper = useSyncExternalStore(subscribePaper, readPaper, () => "A4" as const);
  function choosePaper(next: RentBillPaperSize) {
    try { localStorage.setItem("rentBillPaper", next); } catch { /* not remembered */ }
    window.dispatchEvent(new Event("rentBillPaper"));
  }
  return [paper, choosePaper] as const;
}

export type DueWithUnit = ArrearsCandidate & { unit?: string | null };

// How an earlier due is named, on screen and on paper.
export function useDueText() {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const labels = useRentBillLabels();
  const dueLabel = (due: DueWithUnit) => {
    const what = due.kind === "rent" ? t("invoiceRentLabel")
      : `${labels[(due.type ?? "OTHER") as keyof typeof labels]}${due.meterLabel ? ` · ${due.meterLabel}` : ""}`;
    return `${due.unit ? `${t("unit")} ${due.unit} · ` : ""}${what} · ${monthLabel(due.month, locale)}`;
  };
  // "৳9,470 of ৳9,500 already received": shown when only the balance of a charge is still due.
  const dueNote = (due: ArrearsCandidate) => due.paidCents > 0
    ? t("rentBillDuePartial", { paid: money(due.paidCents), total: money(due.dueCents) }) : null;
  // How the earlier dues read on the paper: one by one, or one line per charge when there are many.
  const printedDues = (dues: DueWithUnit[]) => dues.length <= DUES_LISTED_ONE_BY_ONE
    ? dues.map((due) => `${dueLabel(due)} ${money(due.remainingCents)}${dueNote(due) ? ` (${dueNote(due)})` : ""}`).join(" · ")
    : groupDues(dues).map((group) => group.count === 1
      ? `${dueLabel(group.sample)} ${money(group.remainingCents)}`
      : `${dueLabel(group.sample).split(" · ").slice(0, -1).join(" · ")} (${shortMonthLabel(group.first, locale)}–${shortMonthLabel(group.last, locale)}, ${t("moveOutDueMonths", { count: group.count })}) ${money(group.remainingCents)}`).join(" · ");
  return { dueLabel, dueNote, printedDues };
}

export function useRentBillLabels() {
  const t = useTranslations("Properties");
  return {
    ARREARS: t("rentBillPreviousDues"),
    RENT: t("invoiceRentLabel"), ELECTRICITY: t("utilityTypeElectricity"), GAS: t("utilityTypeGas"),
    WATER: t("utilityTypeWater"), WASTE: t("utilityTypeWaste"),
    SECURITY: t("utilityTypeSecurity"), SERVICE_TAX: t("utilityTypeServiceTax"), OTHER: t("cashMemoOtherCharges"),
  };
}

// The printed bill: the tenant's copy and the office copy. Hidden on screen.
export function RentBillPaper({ rows, header, correction, paper, preview = false }: {
  rows: RentBillPrintRow[];
  // Bill number and date as they should print.
  header: ComponentProps<typeof CashMemoHeader>;
  // Which correction of an already printed bill this is (0 for the first print).
  correction: number;
  paper: RentBillPaperSize;
  // Show one copy on screen (it is not printed from here).
  preview?: boolean;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const labels = useRentBillLabels();
  const { printedDues } = useDueText();
  const expected = rows.reduce((sum, row) => sum + row.remainingCents, 0);
  const dense = rows.some(({ key }) => key === "ARREARS");
  // Last resort for a very long bill: print it a little smaller so both copies still share one sheet.
  const duesText = rows.flatMap((row) => row.details?.length ? [printedDues(row.details)] : []).join("").length;
  // Roughly how many printed lines the table takes: its rows, meter readings and the older-dues text.
  const billLines = rows.length + rows.reduce((sum, row) => sum + row.readings.length, 0) + Math.ceil(duesText / 110);
  const fitClass = billLines >= 18 ? " rent-bill-paper-copy--fit2" : billLines >= 13 ? " rent-bill-paper-copy--fit1" : "";
  const copyClass = `${cashMemoClassName} rent-bill-paper-copy${dense ? " rent-bill-paper-copy--dense" : ""}${fitClass}`;
  const revisionNote = correction > 0 ? ` · ${t("rentBillRevisionLabel", { count: correction })}` : "";

  const contents = (
    <>
      <CashMemoHeader {...header} />
      <table className="w-full border-collapse text-sm">
        <thead><tr className="border-b">
          <th scope="col" className="p-2 text-start">{t("cashMemoCharge")}</th>
          <th scope="col" className="p-2 text-end">{t("invoiceSimpleBillTotal")}</th>
          <th scope="col" className="p-2 text-end">{t("invoiceSimplePaid")}</th>
          <th scope="col" className="p-2 text-end">{t("remaining")}</th>
        </tr></thead>
        <tbody>
          {rows.map((row) => (
            <Fragment key={row.key}>
              <tr className={row.details?.length ? undefined : "border-b"}>
                <th scope="row" className="p-2 text-start">
                  {labels[row.key]}
                  {row.readings.map((reading, index) => (
                    <CashMemoReading key={index} {...reading} compact={row.readings.length > 1} label={t("cashMemoReading")} unitLabel={t("cashMemoUnits")}
                      missing={t("cashMemoReadingMissing")} locale={locale} />
                  ))}
                </th>
                {row.dueCents == null ? <td colSpan={3} className="min-w-28 border-b border-dashed p-2" /> : (
                  <>
                    <td className="p-2 text-end tabular-nums">{money(row.dueCents)}</td>
                    <td className="p-2 text-end tabular-nums">{money(row.dueCents - row.remainingCents)}</td>
                    <td className="p-2 text-end tabular-nums">{money(row.remainingCents)}</td>
                  </>
                )}
              </tr>
              {row.details?.length ? (
                <tr className="border-b">
                  <td colSpan={4} className="cash-memo-arrears px-2 pb-1 text-xs">{printedDues(row.details)}</td>
                </tr>
              ) : null}
            </Fragment>
          ))}
        </tbody>
      </table>
      <p className="flex justify-between gap-2 font-semibold"><span>{t("rentBillExpected")}</span><span>{money(expected)}</span></p>
      <CashMemoSignatures tenant={t("cashMemoTenantSignature")} company={t("cashMemoCompanySignature")} />
    </>
  );

  // On screen, before printing: one copy, exactly as it will come out.
  if (preview) return <section className={`${copyClass} print:hidden`}>{contents}</section>;

  return (
    <div data-testid="issued-rent-bill-copy" className={`print-invoice-a4 hidden print:block${paper === "A5" ? " rent-bill-a5" : ""}`}>
      <section className={copyClass}>
        <p className="rent-bill-copy-label">{t("rentBillTenantCopy")}{revisionNote}</p>
        {contents}
      </section>
      <div className="rent-bill-cut-line" aria-hidden="true"><Scissors /></div>
      <section className={copyClass}>
        <p className="rent-bill-copy-label">{t("rentBillOfficeCopy")}{revisionNote}</p>
        {contents}
      </section>
    </div>
  );
}
