"use client";

import { flushSync } from "react-dom";
import { Fragment, useState, useSyncExternalStore, useTransition, type ComponentProps, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Plus, Printer, Scissors } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CashMemoHeader, CashMemoReading, CashMemoSignatures, cashMemoClassName } from "@/components/properties/cash-memo";
import { useRouter } from "@/i18n/navigation";
import { confirmRentBillPrint, reserveRentBillNumber, saveRentBillReady } from "@/lib/actions/rent-bill-print";
import type { BillChoice } from "@/lib/rent-bill-ready";
import { addOlderRentDue } from "@/lib/actions/tenant-rent";
import { addOlderUtilityDue } from "@/lib/actions/utility-bills";
import { paymentMonthRange, previousPaymentMonth } from "@/lib/payment-month";
import { Input } from "@/components/ui/input";
import { useBillDraft, useBillSession } from "@/components/properties/bill-form-session";
import { formatTaka, monthLabel, shortMonthLabel } from "@/lib/format";
import { combineBillRows } from "@/lib/combined-bill";
import { arrearsRow, DUES_LISTED_ONE_BY_ONE, groupDues, isSmallLeftover, type ArrearsCandidate, type RentBillPrintKey, type RentBillPrintRow } from "@/lib/rent-bill-print";

const money = (cents: number) => formatTaka(cents / 100, 2);

// One of several units billed together on this form. Its dues are listed with ids "leaseId:id".
export type BillUnit = {
  leaseId: string; unit: string; revision: number; billNumber: string;
  rows: RentBillPrintRow[]; arrears: ArrearsCandidate[];
  olderDueMonths: string[]; olderRentByMonth: Record<string, number>; leaseStartMonth: string;
  choice: BillChoice | null;
};

const subscribePaper = (notify: () => void) => { window.addEventListener("rentBillPaper", notify); return () => window.removeEventListener("rentBillPaper", notify); };
const readPaper = () => { try { return localStorage.getItem("rentBillPaper") === "A5" ? "A5" as const : "A4" as const; } catch { return "A4" as const; } };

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
  const [printedDraft, setPrintedDraft] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [addingDue, setAddingDue] = useState(false);
  // A due added by hand belongs to one unit.
  const [dueUnitId, setDueUnitId] = useState(units?.[0]?.leaseId ?? leaseId);
  const dueUnit = units?.find((unit) => unit.leaseId === dueUnitId);
  const olderDueMonths = dueUnit?.olderDueMonths ?? singleOlderMonths;
  const olderRentByMonth = dueUnit?.olderRentByMonth ?? singleOlderRent;
  const leaseStartMonth = dueUnit?.leaseStartMonth ?? singleStartMonth;
  // A one-unit bill keeps the dues exactly as given: the server rebuilds the same rows to check the
  // print, and any extra field here would make saving it fail.
  const arrearsCandidates: (ArrearsCandidate & { unit?: string | null })[] = units
    ? units.flatMap((unit) => unit.arrears.map((due) => ({ ...due, id: `${unit.leaseId}:${due.id}`, meterLabel: due.meterLabel ?? null, unit: unit.unit })))
    : singleCandidates;
  const [dueKind, setDueKind] = useState<"RENT" | "ELECTRICITY" | "GAS" | "WASTE" | "SECURITY" | "OTHER">(olderDueMonths.length ? "RENT" : "ELECTRICITY");
  const [dueMonth, setDueMonth] = useState("");
  const [dueYear, setDueYear] = useState("");
  // A4 puts both copies on one sheet; A5 prints one copy per page. Remembered on this device.
  const paper = useSyncExternalStore(subscribePaper, readPaper, () => "A4" as const);
  function choosePaper(next: "A4" | "A5") {
    try { localStorage.setItem("rentBillPaper", next); } catch { /* not remembered */ }
    window.dispatchEvent(new Event("rentBillPaper"));
  }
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
  const labels = {
    ARREARS: t("rentBillPreviousDues"),
    RENT: t("invoiceRentLabel"), ELECTRICITY: t("utilityTypeElectricity"), GAS: t("utilityTypeGas"),
    WATER: t("utilityTypeWater"), WASTE: t("utilityTypeWaste"),
    SECURITY: t("utilityTypeSecurity"), SERVICE_TAX: t("utilityTypeServiceTax"), OTHER: t("cashMemoOtherCharges"),
  };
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
  const dueLabel = (due: ArrearsCandidate & { unit?: string | null }) => {
    const what = due.kind === "rent" ? t("invoiceRentLabel")
      : `${labels[(due.type ?? "OTHER") as keyof typeof labels]}${due.meterLabel ? ` · ${due.meterLabel}` : ""}`;
    return `${due.unit ? `${t("unit")} ${due.unit} · ` : ""}${what} · ${monthLabel(due.month, locale)}`;
  };
  // "৳9,470 of ৳9,500 already received" — shown when only the balance of a charge is still due.
  const dueNote = (due: ArrearsCandidate) => due.paidCents > 0
    ? t("rentBillDuePartial", { paid: money(due.paidCents), total: money(due.dueCents) }) : null;
  const draftSnapshot = JSON.stringify(draft);
  // How the earlier dues read on the paper.
  const printedDues = (dues: (ArrearsCandidate & { unit?: string | null })[]) => dues.length <= DUES_LISTED_ONE_BY_ONE
    ? dues.map((due) => `${dueLabel(due)} ${money(due.remainingCents)}${dueNote(due) ? ` (${dueNote(due)})` : ""}`).join(" · ")
    : groupDues(dues).map((group) => group.count === 1
      ? `${dueLabel(group.sample)} ${money(group.remainingCents)}`
      : `${dueLabel(group.sample).split(" · ").slice(0, -1).join(" · ")} (${shortMonthLabel(group.first, locale)}–${shortMonthLabel(group.last, locale)}, ${t("moveOutDueMonths", { count: group.count })}) ${money(group.remainingCents)}`).join(" · ");
  const copy = open ? draft : printed ?? rows;
  const expected = copy.reduce((sum, row) => sum + row.remainingCents, 0);
  const denseCopy = copy.some(({ key }) => key === "ARREARS");
  // Last resort for a very long bill: print it a little smaller so both copies still share one sheet.
  const duesText = copy.flatMap((row) => row.details?.length ? [printedDues(row.details)] : []).join("").length;
  // Roughly how many printed lines the table takes: its rows, meter readings and the older-dues text.
  const billLines = copy.length + copy.reduce((sum, row) => sum + row.readings.length, 0) + Math.ceil(duesText / 110);
  const fitClass = billLines >= 18 ? " rent-bill-paper-copy--fit2" : billLines >= 13 ? " rent-bill-paper-copy--fit1" : "";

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

  function print() {
    if (session?.blocked) return;
    const jobs = hasTyped() ? captureTyped() : null;
    startTransition(async () => {
      // The paper must show what is saved: save first, and let the new amounts appear.
      if (jobs) {
        if (await saveTyped(jobs)) {
          router.refresh();
          toast.success(t("rentBillTypedSaved"));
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
        await document.fonts.ready;
        window.print();
        if (open) setPrintedDraft(draftSnapshot);
      } catch {
        toast.error(t("rentBillNumberFailed"));
      }
    });
  }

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

  function confirm() {
    if (session?.blocked || printedDraft !== draftSnapshot) return;
    startTransition(async () => {
      try {
        let saved = true;
        if (unitDrafts) {
          for (const unit of unitDrafts) {
            saved = saved && await confirmRentBillPrint(unit.leaseId, month, unit.revision, unit.draft.map(({ key }) => key), JSON.stringify(unit.draft), unit.ids);
          }
        } else {
          saved = await confirmRentBillPrint(leaseId, month, revision, draft.map(({ key }) => key), printedDraft, chosenArrears);
        }
        if (saved) {
          toast.success(t("rentBillPrinted"));
          if (embedded && window.parent !== window) {
            window.parent.postMessage("rent-bill-print-saved", window.location.origin);
          } else {
            router.push(returnTo);
          }
          return;
        }
      } catch {
        // Keep the selection available if saving fails.
      }
      toast.error(t("rentBillPrintChanged"));
      setPrintedDraft(null);
      router.refresh();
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
  const intlLocale = locale === "bn" ? "bn-BD" : "en-US";
  const monthsOfYear = dueMonthOptions.filter((option) => option.startsWith(`${selectedYear}-`));
  const dueAmountNumber = Number(dueAmount);
  const dueItem = (due: ArrearsCandidate & { unit?: string | null }) => (
    <li key={due.id}>
      <label className="flex cursor-pointer items-center gap-3 py-1 text-sm">
        <input type="checkbox" checked={chosenArrears.includes(due.id)}
          onChange={(event) => {
            const checked = event.target.checked;
            setChosenArrears((previous) => checked ? [...previous, due.id] : previous.filter((id) => id !== due.id));
            setPrintedDraft(null);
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
  const dueGroup = (title: string, empty: string, dues: (ArrearsCandidate & { unit?: string | null })[]) => (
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
            setPrintedDraft(null);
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
        setPrintedDraft(null);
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
  const copyContents = (
    <>
      <CashMemoHeader {...header} billNumber={billNumber || "—"} date={!open && printedDate ? printedDate : header.date} />
      <table className="w-full border-collapse text-sm">
        <thead><tr className="border-b">
          <th scope="col" className="p-2 text-start">{t("cashMemoCharge")}</th>
          <th scope="col" className="p-2 text-end">{t("invoiceSimpleBillTotal")}</th>
          <th scope="col" className="p-2 text-end">{t("invoiceSimplePaid")}</th>
          <th scope="col" className="p-2 text-end">{t("remaining")}</th>
        </tr></thead>
        <tbody>
          {copy.map((row) => (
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
                else { setOpen(false); setPrintedDraft(null); }
              }}>
                {t("cancel")}
              </Button>
              <select aria-label={t("rentBillPaperSize")} value={paper} onChange={(event) => choosePaper(event.target.value === "A5" ? "A5" : "A4")}
                className="h-9 rounded-lg border bg-card px-2 text-sm">
                <option value="A4">{t("rentBillPaperA4")}</option>
                <option value="A5">{t("rentBillPaperA5")}</option>
              </select>
              <Button type="button" variant={readyNote ? "outline" : "default"} onClick={saveReady} disabled={!draft.length || pending}>{t("rentBillPrepare")}</Button>
              <Button type="button" variant={readyNote ? "default" : "outline"} onClick={print} disabled={!draft.length || pending}><Printer className="size-4" />{t("invoicePrintBill")}</Button>
              {printedDraft === draftSnapshot ? (
                <Button type="button" variant="outline" disabled={pending} onClick={confirm}>{t("rentBillConfirmPrinted")}</Button>
              ) : null}
            </div>
          </section>
        ) : (
          <div className="flex flex-wrap gap-2">
            {printed ? <Button type="button" variant="outline" disabled={pending} onClick={print}>{t("rentBillReprint")}</Button> : null}
            <Button type="button" variant="outline" onClick={() => setOpen(true)}>
              {revision ? t("rentBillCorrection") : t("rentBillPrintOptions")}
            </Button>
          </div>
        )}
      </div>
      <div data-testid="issued-rent-bill-copy" className={`print-invoice-a4 hidden print:block${paper === "A5" ? " rent-bill-a5" : ""}`}>
        <section className={`${cashMemoClassName} rent-bill-paper-copy${denseCopy ? " rent-bill-paper-copy--dense" : ""}${fitClass}`}>
          <p className="rent-bill-copy-label">{t("rentBillTenantCopy")}{correction > 0 ? ` · ${t("rentBillRevisionLabel", { count: correction })}` : ""}</p>
          {copyContents}
        </section>
        <div className="rent-bill-cut-line" aria-hidden="true"><Scissors /></div>
        <section className={`${cashMemoClassName} rent-bill-paper-copy${denseCopy ? " rent-bill-paper-copy--dense" : ""}${fitClass}`}>
          <p className="rent-bill-copy-label">{t("rentBillOfficeCopy")}{correction > 0 ? ` · ${t("rentBillRevisionLabel", { count: correction })}` : ""}</p>
          {copyContents}
        </section>
      </div>
    </>
  );
}
