"use client";

import { flushSync } from "react-dom";
import { Fragment, useEffect, useRef, useState, useTransition, type ComponentProps, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Eye, Plus, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { CashMemoHeader } from "@/components/properties/cash-memo";
import { RentBillPaper, useDueText, useRentBillLabels, useRentBillPaper, type DueWithUnit } from "@/components/properties/rent-bill-paper";
import { useRouter } from "@/i18n/navigation";
import { confirmRentBillPrint, reserveRentBillNumber, saveRentBillReady } from "@/lib/actions/rent-bill-print";
import type { BillChoice } from "@/lib/rent-bill-ready";
import { addOlderRentDue } from "@/lib/actions/tenant-rent";
import { addOlderUtilityDue } from "@/lib/actions/utility-bills";
import { paymentMonthRange, previousPaymentMonth } from "@/lib/payment-month";
import { Input } from "@/components/ui/input";
import { useBillDraft, useBillSession } from "@/components/properties/bill-form-session";
import { formatTaka } from "@/lib/format";
import { combineBillRows } from "@/lib/combined-bill";
import { arrearsRow, isSmallLeftover, type ArrearsCandidate, type RentBillPrintKey, type RentBillPrintRow } from "@/lib/rent-bill-print";

const money = (cents: number) => formatTaka(cents / 100, 2);

// One of several units billed together on this form. Its dues are listed with ids "leaseId:id".
export type BillUnit = {
  leaseId: string; unit: string; revision: number; billNumber: string;
  rows: RentBillPrintRow[]; arrears: ArrearsCandidate[];
  olderDueMonths: string[]; olderRentByMonth: Record<string, number>; leaseStartMonth: string;
  choice: BillChoice | null;
};

export function RentBillPrintForm({
  leaseId, month, rows, printed, printedDate, revision, header, prepare, returnTo, embedded = false, utilityEditors, arrearsCandidates: singleCandidates = [], olderDueMonths: singleOlderMonths = [], olderRentByMonth: singleOlderRent = {}, canAddDue = false, leaseStartMonth: singleStartMonth = "", arrearsOnly = false, units, choice = null, readyNote, taxControl,
}: {
  leaseId: string;
  month: string;
  rows: RentBillPrintRow[];
  printed: RentBillPrintRow[] | null;
  printedDate?: string;
  revision: number;
  header: ComponentProps<typeof CashMemoHeader>;
  prepare: boolean;
  returnTo: string;
  embedded?: boolean;
  utilityEditors?: Partial<Record<RentBillPrintKey, ReactNode>>;
  // Unpaid dues of earlier months that can be added to this bill.
  arrearsCandidates?: ArrearsCandidate[];
  // Earlier months the app does not track on its own, which can be added by hand, and the usual rent.
  olderDueMonths?: string[];
  // The rent due for each of those months, filled in when a month is chosen.
  olderRentByMonth?: Record<string, number>;
  // Whether an earlier due may be added by hand, and the month the lease started (earliest month for a utility due).
  canAddDue?: boolean;
  leaseStartMonth?: string;
  // Opened from the arrears page: a bill for the earlier dues only, without this month's charges.
  arrearsOnly?: boolean;
  // Several units of one tenant on one bill: `rows` is then their total.
  units?: BillUnit[];
  // What was saved (or last printed) for this bill, and who saved it if it is still waiting to print.
  choice?: BillChoice | null;
  readyNote?: string;
  taxControl?: ReactNode;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const router = useRouter();
  const session = useBillSession();
  const [open, setOpen] = useState(prepare);
  const [billNumber, setBillNumber] = useState(header.billNumber);
  const [pending, startTransition] = useTransition();
  // Typed bills were just saved: print once the saved amounts are on screen.
  const printAfterSave = useRef(false);
  const [showPaper, setShowPaper] = useState(false);
  const [addingDue, setAddingDue] = useState(false);
  // A due added by hand belongs to one unit.
  const [dueUnitId, setDueUnitId] = useState(units?.[0]?.leaseId ?? leaseId);
  const dueUnit = units?.find((unit) => unit.leaseId === dueUnitId);
  const olderDueMonths = dueUnit?.olderDueMonths ?? singleOlderMonths;
  const olderRentByMonth = dueUnit?.olderRentByMonth ?? singleOlderRent;
  const leaseStartMonth = dueUnit?.leaseStartMonth ?? singleStartMonth;
  // A one-unit bill keeps the dues exactly as given: the server rebuilds the same rows to check the
  // print, and any extra field here would make saving it fail.
  const arrearsCandidates: DueWithUnit[] = units
    ? units.flatMap((unit) => unit.arrears.map((due) => ({ ...due, id: `${unit.leaseId}:${due.id}`, meterLabel: due.meterLabel ?? null, unit: unit.unit })))
    : singleCandidates;
  const [dueKind, setDueKind] = useState<"RENT" | "ELECTRICITY" | "GAS" | "WASTE" | "SECURITY" | "OTHER">(olderDueMonths.length ? "RENT" : "ELECTRICITY");
  const [dueMonth, setDueMonth] = useState("");
  const [dueYear, setDueYear] = useState("");
  // A4 puts both copies on one sheet; A5 prints one copy per page. Remembered on this device.
  const [paper, choosePaper] = useRentBillPaper();
  const [dueAmount, setDueAmount] = useState("");
  // A bill that is already printed keeps its lines; only a new dues-only bill leaves out this month's charges.
  const duesOnly = arrearsOnly && !printed;
  const draftKey = duesOnly ? `print:${month}:dues` : `print:${month}`;
  const unitChoices = units?.flatMap((unit) => unit.choice ? [unit] : []) ?? [];
  const [selected, setSelected] = useBillDraft<RentBillPrintKey[]>(`${draftKey}:selected`, () =>
    duesOnly ? []
      : unitChoices.length ? [...new Set(unitChoices.flatMap((unit) => unit.choice!.selected))]
      : choice ? choice.selected
      : (printed ?? rows).flatMap(({ key }) => key === "ARREARS" ? [] : [key]));
  // A bill already saved or printed keeps what it carried; a new one starts with every earlier due on it,
  // so nothing owed is missing from the paper unless someone unticks it.
  const [chosenArrears, setChosenArrears] = useBillDraft<string[]>(`${draftKey}:arrears`, () => units && unitChoices.length
    ? units.flatMap((unit) => (unit.choice ? unit.choice.arrearsIds : unit.arrears.map((due) => due.id)).map((id) => `${unit.leaseId}:${id}`))
    : choice ? choice.arrearsIds
    : printed
    ? printed.find(({ key }) => key === "ARREARS")?.lines.map(({ id }) => id) ?? []
    : arrearsCandidates.map(({ id }) => id));
  const labels = useRentBillLabels();
  const { dueLabel, dueNote } = useDueText();
  const arrears = arrearsRow(arrearsCandidates, chosenArrears);
  // What each unit contributes, in the shape its own bill record keeps.
  const printsRow = (key: RentBillPrintRow["key"]) => key !== "ARREARS" && (key === "SERVICE_TAX" || selected.includes(key));
  const unitDrafts = units?.map((unit) => {
    const ids = chosenArrears.flatMap((id) => id.startsWith(`${unit.leaseId}:`) ? [id.slice(unit.leaseId.length + 1)] : []);
    const own = arrearsRow(unit.arrears, ids);
    return { ...unit, ids, draft: [...unit.rows.filter(({ key }) => printsRow(key)), ...(own ? [own] : [])] };
  });
  const draft = unitDrafts
    ? combineBillRows(unitDrafts.map((unit) => ({ unit: unit.unit, rows: unit.draft })))
    : [...rows.filter(({ key }) => printsRow(key)), ...(arrears ? [arrears] : [])];
  const draftSnapshot = JSON.stringify(draft);
  const copy = open ? draft : printed ?? rows;
  const expected = copy.reduce((sum, row) => sum + row.remainingCents, 0);

  // Saves every bill or rate still only typed in the popup. The typed values are taken down
  // when this is called, before anything is switched off for saving.
  function captureTyped() {
    return [...(session?.savers.values() ?? [])].map((capture) => capture());
  }
  async function saveTyped(jobs: (() => Promise<boolean>)[]) {
    for (const save of jobs) {
      if (!await save()) {
        toast.error(t("rentBillTypedInvalid"));
        return false;
      }
    }
    return true;
  }
  const hasTyped = () => Boolean(session && [...session.drafts.keys()].some((key) => key.startsWith("utility:")));

  // Writes down the bill that was just sent to the printer, exactly as it was on the paper.
  async function recordPrinted(snapshot: string) {
    try {
      let saved = true;
      if (unitDrafts) {
        for (const unit of unitDrafts) {
          saved = saved && await confirmRentBillPrint(unit.leaseId, month, unit.revision, unit.draft.map(({ key }) => key), JSON.stringify(unit.draft), unit.ids);
        }
      } else {
        saved = await confirmRentBillPrint(leaseId, month, revision, draft.map(({ key }) => key), snapshot, chosenArrears);
      }
      if (saved) {
        session?.clear(`${draftKey}:`);
        if (embedded && window.parent !== window) {
          // The popup closes at once, so the page behind it says so.
          window.parent.postMessage("rent-bill-printed", window.location.origin);
        } else {
          toast.success(t("rentBillPrintedSaved"));
          router.push(returnTo);
        }
        return;
      }
    } catch {
      // Keep the selection available if saving fails.
    }
    toast.error(t("rentBillPrintChanged"));
    router.refresh();
  }

  // One press: save anything typed, print, and write the bill down as printed. A reprint of a
  // printed bill (form closed) prints the same paper again and records nothing.
  function print(afterSave = false) {
    if (session?.blocked) return;
    const jobs = !afterSave && hasTyped() ? captureTyped() : null;
    startTransition(async () => {
      // The paper must show what is saved: save first, let the new amounts appear, then print.
      if (jobs) {
        if (await saveTyped(jobs)) {
          session?.clear("utility:");
          printAfterSave.current = true;
          router.refresh();
        }
        return;
      }
      try {
        if (units) {
          // Every unit gets its own number on record; the bill shows the first unit's.
          const numbers: string[] = [];
          for (const unit of units) {
            const number = unit.billNumber || await reserveRentBillNumber(unit.leaseId, month);
            if (!number) {
              toast.error(t("rentBillNumberFailed"));
              return;
            }
            numbers.push(number);
          }
          flushSync(() => setBillNumber(numbers[0]));
        } else if (!billNumber) {
          const assigned = await reserveRentBillNumber(leaseId, month);
          if (!assigned) {
            toast.error(t("rentBillNumberFailed"));
            return;
          }
          flushSync(() => setBillNumber(assigned));
        }
      } catch {
        toast.error(t("rentBillNumberFailed"));
        return;
      }
      await document.fonts.ready;
      const snapshot = draftSnapshot;
      window.print();
      if (open) await recordPrinted(snapshot);
    });
  }

  // After the typed bills are saved and the page has the new amounts, print straight away.
  useEffect(() => {
    if (pending || !printAfterSave.current) return;
    printAfterSave.current = false;
    print(true);
  });

  function saveReady() {
    if (session?.blocked) return;
    const jobs = captureTyped();
    startTransition(async () => {
      try {
        if (!await saveTyped(jobs)) return;
        const bills = unitDrafts
          ? unitDrafts.map((unit) => ({ leaseId: unit.leaseId, selected: [...selected], arrearsIds: unit.ids }))
          : [{ leaseId, selected: [...selected], arrearsIds: arrears?.lines.map(({ id }) => id) ?? [] }];
        if (await saveRentBillReady(month, bills)) {
          toast.success(t("rentBillReadySaved"));
          session?.clear(`${draftKey}:`);
          if (embedded && window.parent !== window) window.parent.postMessage("rent-bill-print-saved", window.location.origin);
          else router.push(returnTo);
          return;
        }
      } catch {
        // Keep the selection on screen.
      }
      toast.error(t("rentBillReadyFailed"));
    });
  }

  // Months a utility due can be added for: from the lease start up to the month before this bill.
  const utilityDueMonths = (() => {
    try { return leaseStartMonth && leaseStartMonth <= previousPaymentMonth(month) ? paymentMonthRange(leaseStartMonth, previousPaymentMonth(month), 600) : []; } catch { return []; }
  })();
  const dueMonthOptions = dueKind === "RENT" ? olderDueMonths : utilityDueMonths;
  // Year first, then only the months of that year that may really be added.
  const dueYears = [...new Set(dueMonthOptions.map((option) => option.slice(0, 4)))].reverse();
  const selectedYear = dueYear || (dueYears.length === 1 ? dueYears[0] : "");
  const intlLocale = locale === "bn" ? "bn-BD-u-nu-latn" : "en-US";
  const monthsOfYear = dueMonthOptions.filter((option) => option.startsWith(`${selectedYear}-`));
  const dueAmountNumber = Number(dueAmount);
  const dueItem = (due: DueWithUnit) => (
    <li key={due.id}>
      <label className="flex cursor-pointer items-center gap-3 py-1 text-sm">
        <input type="checkbox" checked={chosenArrears.includes(due.id)}
          onChange={(event) => {
            const checked = event.target.checked;
            setChosenArrears((previous) => checked ? [...previous, due.id] : previous.filter((id) => id !== due.id));
          }} />
        <span className="flex-1">
          {dueLabel(due)}
          {dueNote(due) ? <span className="block text-xs text-muted-foreground">
            {dueNote(due)}{isSmallLeftover(due) ? ` · ${t("rentBillSmallLeftover")}` : ""}
          </span> : null}
        </span>
        <span className="tabular-nums">{money(due.remainingCents)}</span>
      </label>
    </li>
  );
  const dueGroup = (title: string, empty: string, dues: DueWithUnit[]) => (
    <div className="mt-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
      {dues.length ? <ul className="divide-y">{dues.map(dueItem)}</ul> : <p className="py-1 text-sm text-muted-foreground">{empty}</p>}
    </div>
  );
  const dueKinds = [["RENT", labels.RENT], ["ELECTRICITY", labels.ELECTRICITY], ["GAS", labels.GAS], ["WASTE", labels.WASTE], ["SECURITY", labels.SECURITY], ["OTHER", labels.OTHER]] as const;
  const previousDues = arrearsCandidates.length || canAddDue ? (
    <div className="min-w-0 bg-muted/30 px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{t("rentBillPreviousDues")}{arrearsCandidates.length ? null : <span className="font-normal text-muted-foreground">: {t("rentBillNoDues")}</span>}</p>
        {canAddDue && !addingDue ? (
          <Button type="button" variant="outline" size="sm" className="h-7" onClick={() => {
            setDueKind(olderDueMonths.length ? "RENT" : "ELECTRICITY");
            setAddingDue(true);
          }}>{t("rentBillAddOlderDue")}</Button>
        ) : null}
      </div>
      {arrearsCandidates.length ? (
        <>
          {dueGroup(t("rentBillRentDues"), t("rentBillNoRentDues"), arrearsCandidates.filter((due) => due.kind === "rent"))}
          {dueGroup(t("rentBillUtilityDues"), t("rentBillNoUtilityDues"), arrearsCandidates.filter((due) => due.kind === "utility"))}
        </>
      ) : null}
      {canAddDue && addingDue ? (
        <div className="mt-3 space-y-1 border-t pt-2">
          {units ? (
            <label className="flex items-center gap-2 text-sm">
              {t("unit")}
              <select value={dueUnitId} onChange={(event) => { setDueUnitId(event.target.value); setDueKind("ELECTRICITY"); setDueYear(""); setDueMonth(""); setDueAmount(""); }}
                className="h-9 rounded-lg border bg-card px-2 text-sm">
                {units.map((unit) => <option key={unit.leaseId} value={unit.leaseId}>{unit.unit}</option>)}
              </select>
            </label>
          ) : null}
          <div className="grid gap-2 min-[560px]:grid-cols-[1fr_auto_1fr_1fr_auto]">
            <select aria-label={t("rentBillOlderDueFor")} value={dueKind}
              onChange={(event) => { setDueKind(event.target.value as typeof dueKind); setDueYear(""); setDueMonth(""); setDueAmount(""); }}
              className="h-9 w-full rounded-lg border bg-card px-2 text-sm">
              {dueKinds.filter(([kind]) => kind !== "RENT" || olderDueMonths.length > 0).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
            </select>
            <select aria-label={t("rentBillOlderDueYear")} value={selectedYear}
              onChange={(event) => { setDueYear(event.target.value); setDueMonth(""); setDueAmount(""); }}
              className="h-9 w-full rounded-lg border bg-card px-2 text-sm min-[560px]:w-24">
              <option value="">{t("rentBillOlderDueYear")}</option>
              {dueYears.map((year) => <option key={year} value={year}>{new Date(Number(year), 0, 1).toLocaleDateString(intlLocale, { year: "numeric" })}</option>)}
            </select>
            <select aria-label={t("rentBillOlderDueMonth")} value={dueMonth} disabled={!selectedYear} onChange={(event) => {
                setDueMonth(event.target.value);
                const rent = dueKind === "RENT" ? olderRentByMonth[event.target.value] : undefined;
                if (rent) setDueAmount(String(rent));
              }}
              className="h-9 w-full rounded-lg border bg-card px-2 text-sm disabled:opacity-60">
              <option value="">{t("rentBillOlderDueMonth")}</option>
              {monthsOfYear.map((option) => <option key={option} value={option}>{new Date(2000, Number(option.slice(5)) - 1, 1).toLocaleDateString(intlLocale, { month: "long" })}</option>)}
            </select>
            <Input aria-label={t("rentBillOlderDueAmount")} type="number" min={0.01} step="0.01" value={dueAmount}
              placeholder={t("rentBillOlderDueAmount")}
              onChange={(event) => setDueAmount(event.target.value)} />
            <div className="flex gap-1">
              <Button type="button" size="sm" disabled={!dueMonth || !(dueAmountNumber > 0)} onClick={addDue}>{t("rentBillOlderDueSave")}</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setAddingDue(false)}>{t("cancel")}</Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{t(dueKind === "RENT" ? "rentBillOlderDueHint" : "rentBillOlderUtilityDueHint")}</p>
        </div>
      ) : null}
    </div>
  ) : null;

  const baseRows = rows.filter((row) => row.key !== "ARREARS");
  const otherRows = baseRows.filter((row) => row.key !== "RENT" && row.key !== "ELECTRICITY" && row.key !== "SERVICE_TAX");
  // Gas, water and the like: added on demand; one that already has a bill is always shown.
  const [addedCharges, setAddedCharges] = useState<RentBillPrintKey[]>(() => otherRows.flatMap((row) => row.dueCents != null ? [row.key as RentBillPrintKey] : []));
  const chargeShown = (row: RentBillPrintRow) => row.dueCents != null || addedCharges.includes(row.key as RentBillPrintKey);
  // One line per charge: tick to print it, amount on the right, its own fields underneath.
  const rowLine = (row: RentBillPrintRow, boxed = false) => (
    <div key={row.key} className={boxed ? "min-w-0 rounded-md border px-3 py-2" : "min-w-0 px-3 py-3"}>
      <label className="flex cursor-pointer items-center gap-3 text-sm">
        <input type="checkbox" checked={selected.includes(row.key as RentBillPrintKey)}
          onChange={(event) => {
            const checked = event.target.checked;
            setSelected((previous) => checked ? [...previous, row.key as RentBillPrintKey] : previous.filter((key) => key !== row.key));
          }} />
        <span className="flex-1 font-medium">{labels[row.key]}</span>
        <span className="tabular-nums font-medium">{row.dueCents == null ? "—" : money(row.remainingCents)}</span>
      </label>
      {utilityEditors?.[row.key as RentBillPrintKey]}
    </div>
  );

  function addDue() {
    if (!dueMonth || !(dueAmountNumber > 0)) return;
    startTransition(async () => {
      try {
        const target = units ? dueUnitId : leaseId;
        const result = dueKind === "RENT" ? await addOlderRentDue(target, dueMonth, dueAmountNumber)
          : await addOlderUtilityDue(target, dueKind, dueMonth, dueAmountNumber);
        if (!result.ok) {
          toast.error(t(result.error === "exists" ? "rentBillOlderDueExists" : "rentBillOlderDueFailed"));
          return;
        }
        toast.success(t("rentBillOlderDueAdded"));
        const ownId = "id" in result ? String(result.id) : dueMonth;
        const newId = units ? `${target}:${ownId}` : ownId;
        setChosenArrears((previous) => [...previous, newId]);
        setAddingDue(false);
        setDueMonth("");
        setDueYear("");
        setDueAmount("");
        router.refresh();
      } catch {
        toast.error(t("rentBillOlderDueFailed"));
      }
    });
  }

  const correction = open ? revision : revision - 1;
  return (
    <>
      <div className="space-y-2 print:hidden">
        {billNumber ? <p className="text-xs text-muted-foreground">
          {t("cashMemoBillNumber")} <strong className="tabular-nums text-foreground">{billNumber}</strong>
        </p> : null}
        {open ? (
          <section className={`mx-auto flex w-full max-w-4xl flex-col gap-3 rounded-lg border bg-card p-2 sm:p-4${embedded ? " min-h-[calc(100dvh-8.5rem)]" : ""}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <h2 className="text-base font-semibold">{t(duesOnly ? "rentBillPrintArrears" : revision ? "rentBillCorrection" : "rentBillPrintOptions")}</h2>
              <p className="hidden text-xs text-muted-foreground sm:block">{t("rentBillChooseLines")}</p>
            </div>
            {readyNote ? <p className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm font-medium">{readyNote}</p> : null}
            <fieldset disabled={pending} className="min-w-0 divide-y rounded-md border">
              {duesOnly ? previousDues : baseRows.filter((row) => row.key === "RENT").map((row) => (
                <Fragment key={row.key}>{rowLine(row)}{previousDues}</Fragment>
              ))}
              {duesOnly ? null : baseRows.filter((row) => row.key === "ELECTRICITY").map((row) => rowLine(row))}
              {duesOnly || !taxControl ? null : <div className="px-3 py-3">{taxControl}</div>}
              {otherRows.length && !duesOnly ? (
                <div className="space-y-2 px-3 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="me-1 text-sm font-medium">{t("rentBillAddCharge")}</span>
                    {otherRows.map((row) => (
                      <Button key={row.key} type="button" size="sm" variant={chargeShown(row) ? "secondary" : "outline"}
                        aria-pressed={chargeShown(row)} disabled={row.dueCents != null}
                        onClick={() => setAddedCharges((previous) => previous.includes(row.key as RentBillPrintKey)
                          ? previous.filter((key) => key !== row.key) : [...previous, row.key as RentBillPrintKey])}>
                        <Plus className="size-3.5" />{labels[row.key]}
                      </Button>
                    ))}
                  </div>
                  {otherRows.some(chargeShown) ? (
                    <div className="grid gap-2 min-[640px]:grid-cols-2 min-[1000px]:grid-cols-3">
                      {otherRows.filter(chargeShown).map((row) => rowLine(row, true))}
                    </div>
                  ) : null}
                  <p className="text-xs text-muted-foreground">{t("rentBillOtherBlankHint")}</p>
                </div>
              ) : null}
            </fieldset>
            <div className="sticky bottom-0 z-10 -mx-2 mt-auto flex flex-wrap items-center gap-x-3 gap-y-2 border-t bg-card px-2 py-2 sm:-mx-4 sm:px-4">
              <p className="me-auto flex items-baseline gap-2 text-base font-semibold">
                <span>{t("rentBillExpected")}</span><span className="text-lg tabular-nums">{money(expected)}</span>
              </p>
              <Button type="button" variant="ghost" className="max-sm:hidden" disabled={pending} onClick={() => {
                if (embedded && window.parent !== window) window.parent.postMessage("rent-bill-print-cancelled", window.location.origin);
                else setOpen(false);
              }}>
                {t("cancel")}
              </Button>
              <select aria-label={t("rentBillPaperSize")} value={paper} onChange={(event) => choosePaper(event.target.value === "A5" ? "A5" : "A4")}
                className="h-9 rounded-lg border bg-card px-2 text-sm">
                <option value="A4">{t("rentBillPaperA4")}</option>
                <option value="A5">{t("rentBillPaperA5")}</option>
              </select>
              <Button type="button" variant="outline" onClick={() => setShowPaper((shown) => !shown)} aria-pressed={showPaper}>
                <Eye className="size-4" />{t(showPaper ? "rentBillHidePaper" : "rentBillShowPaper")}
              </Button>
              <Button type="button" variant="ghost" onClick={saveReady} disabled={!draft.length || pending}>{t("rentBillKeepForLater")}</Button>
              <Button type="button" onClick={() => print()} disabled={!draft.length || pending}><Printer className="size-4" />{t("invoicePrintBill")}</Button>
            </div>
            {showPaper ? (
              <div className="overflow-x-auto rounded-md border bg-white p-3 text-black">
                <RentBillPaper preview rows={draft} correction={correction} paper={paper}
                  header={{ ...header, billNumber: billNumber || "—" }} />
              </div>
            ) : null}
          </section>
        ) : (
          <div className="flex flex-wrap gap-2">
            {printed ? <Button type="button" variant="outline" disabled={pending} onClick={() => print()}>{t("rentBillReprint")}</Button> : null}
            <Button type="button" variant="outline" onClick={() => setOpen(true)}>
              {revision ? t("rentBillCorrection") : t("rentBillPrintOptions")}
            </Button>
          </div>
        )}
      </div>
      <RentBillPaper rows={copy} correction={correction} paper={paper}
        header={{ ...header, billNumber: billNumber || "—", date: !open && printedDate ? printedDate : header.date }} />
    </>
  );
}
