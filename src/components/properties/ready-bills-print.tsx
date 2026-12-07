"use client";

import { flushSync } from "react-dom";
import { useState, useTransition, type ComponentProps } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, Check, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { CashMemoHeader } from "@/components/properties/cash-memo";
import { RentBillPaper, useRentBillPaper } from "@/components/properties/rent-bill-paper";
import { Link, useRouter } from "@/i18n/navigation";
import { confirmRentBillPrints, reserveRentBillNumbers } from "@/lib/actions/rent-bill-print";
import { formatTaka } from "@/lib/format";
import type { ReadyBill } from "@/lib/ready-bills-data";

type Header = Omit<ComponentProps<typeof CashMemoHeader>, "property" | "unit" | "name" | "contact" | "billNumber" | "month">;
// A bill's numbers are kept per shop and month.
const numberKey = (leaseId: string, month: string) => `${leaseId}|${month}`;

// Prints every prepared bill, of whatever month, in one go, then records them all as printed.
export function ReadyBillsPrint({ months, month, markets, marketId, bills, partial, header }: {
  // Months that have bills waiting, and the one picked ("" for all).
  months: { month: string; name: string; count: number }[];
  month: string;
  markets: { id: string; name: string }[];
  marketId: string;
  bills: (ReadyBill & { monthName: string })[];
  // Bills that must still be opened one by one.
  partial: { month: string; monthName: string; tenantName: string; propertyName: string; unitText: string }[];
  header: Header;
}) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const [paper, choosePaper] = useRentBillPaper();
  const [pending, startTransition] = useTransition();
  const [numbers, setNumbers] = useState<Record<string, string>>(() =>
    Object.fromEntries(bills.flatMap((bill) => bill.units.flatMap((unit) => unit.billNumber ? [[numberKey(unit.leaseId, bill.month), unit.billNumber]] : []))));
  const [printed, setPrinted] = useState(false);
  const total = bills.reduce((sum, bill) => sum + bill.totalCents, 0) / 100;
  const sheets = paper === "A5" ? bills.length * 2 : bills.length;
  const backHref = month ? `/rent?month=${month}` : "/rent";
  const billNumber = (bill: ReadyBill) => numbers[numberKey(bill.units[0].leaseId, bill.month)];
  const monthCount = new Set(bills.map((bill) => bill.month)).size;

  function choose(next: { month?: string; market?: string }) {
    const picked = { month, market: marketId, ...next };
    const query = new URLSearchParams(Object.entries(picked).filter(([, value]) => value));
    router.push(`/rent/ready-bills${query.size ? `?${query}` : ""}`);
  }

  function printAll() {
    startTransition(async () => {
      try {
        // Every shop gets its number on record before the paper shows it.
        const missing = bills.flatMap((bill) => bill.units
          .filter((unit) => !numbers[numberKey(unit.leaseId, bill.month)]).map((unit) => ({ leaseId: unit.leaseId, month: bill.month })));
        if (missing.length) {
          const assigned = await reserveRentBillNumbers(missing);
          if (!assigned) {
            toast.error(t("rentBillNumberFailed"));
            return;
          }
          flushSync(() => setNumbers((previous) => ({ ...previous, ...assigned })));
        }
        await document.fonts.ready;
        // Only a print window that really opened counts. A browser may refuse it when the click
        // is a while back (getting the numbers took long): then the button is pressed once more.
        let opened = false;
        const onOpen = () => { opened = true; };
        window.addEventListener("beforeprint", onOpen);
        try { window.print(); } finally { window.removeEventListener("beforeprint", onOpen); }
        // The bills just sent to the printer are written down as printed straight away; only if
        // that fails is a button shown to try again.
        if (opened) { if (!await saveAll()) setPrinted(true); }
        else toast.info(t("readyBillsPrintAgain"));
      } catch {
        toast.error(t("rentBillNumberFailed"));
      }
    });
  }

  async function saveAll() {
    try {
      const result = await confirmRentBillPrints(bills.flatMap((bill) => bill.units.map((unit) => ({
        leaseId: unit.leaseId, month: bill.month, revision: unit.revision, keys: unit.keys, preview: unit.preview, arrearsIds: unit.arrearsIds,
      }))));
      if (!result) throw new Error("not saved");
      const failed = bills.filter((bill) => bill.units.some((unit) => result.failed.includes(numberKey(unit.leaseId, bill.month)))).length;
      if (!failed) {
        toast.success(t("readyBillsSaved", { count: bills.length }));
        setPrinted(false);
        router.push(backHref);
        return true;
      }
      toast.error(t("readyBillsSomeFailed", { count: failed }));
      router.refresh();
      return true;
    } catch {
      toast.error(t("readyBillsSaveFailed"));
      return false;
    }
  }

  function confirmAll() {
    startTransition(async () => { if (await saveAll()) setPrinted(false); });
  }

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-4 print:max-w-none">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button variant="outline" render={<Link href={backHref} />} nativeButton={false}>
          <ArrowLeft className="size-4" />{t("rentCollectionTitle")}
        </Button>
      </div>

      <section className="space-y-4 rounded-lg border bg-card p-4 sm:p-6 print:hidden">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{t("readyBillsTitle")}</h1>
          <p className="text-sm text-muted-foreground">{t("readyBillsSubtitle", {
            month: month ? months.find((item) => item.month === month)?.name ?? month : t("readyBillsMonths", { count: monthCount }),
            count: bills.length, amount: formatTaka(total),
          })}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select aria-label={t("readyBillsMonth")} value={month} onChange={(event) => choose({ month: event.target.value, market: "" })}
            disabled={pending} className="h-9 rounded-lg border bg-card px-2 text-sm">
            <option value="">{t("readyBillsAllMonths")}</option>
            {months.map((item) => <option key={item.month} value={item.month}>{t("readyBillsMonthOption", { month: item.name, count: item.count })}</option>)}
          </select>
          <select aria-label={t("readyBillsMarket")} value={marketId} onChange={(event) => choose({ market: event.target.value })}
            disabled={pending} className="h-9 rounded-lg border bg-card px-2 text-sm">
            <option value="">{t("readyBillsAllMarkets")}</option>
            {markets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <select aria-label={t("rentBillPaperSize")} value={paper} onChange={(event) => choosePaper(event.target.value === "A5" ? "A5" : "A4")}
            className="h-9 rounded-lg border bg-card px-2 text-sm">
            <option value="A4">{t("rentBillPaperA4")}</option>
            <option value="A5">{t("rentBillPaperA5")}</option>
          </select>
          <Button type="button" size="lg" onClick={printAll} disabled={!bills.length || pending}>
            <Printer className="size-4" />{t("readyBillsPrintAll", { count: bills.length })}
          </Button>
          {bills.length ? <span className="text-xs text-muted-foreground">{t("readyBillsSheets", { count: sheets, paper })}</span> : null}
        </div>

        {printed ? (
          <div className="space-y-2 rounded-md border border-success/40 bg-success/10 p-3">
            <p className="text-sm">{t("readyBillsConfirmHint")}</p>
            <Button type="button" onClick={confirmAll} disabled={pending}>
              <Check className="size-4" />{t("readyBillsConfirm", { count: bills.length })}
            </Button>
          </div>
        ) : null}

        {bills.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th scope="col" className="py-2 pe-2 text-start font-medium">#</th>
                  <th scope="col" className="py-2 pe-2 text-start font-medium">{t("invoiceBillMonth")}</th>
                  <th scope="col" className="py-2 pe-2 text-start font-medium">{t("readyBillsColShop")}</th>
                  <th scope="col" className="py-2 pe-2 text-start font-medium">{t("readyBillsColTenant")}</th>
                  <th scope="col" className="py-2 pe-2 text-start font-medium">{t("cashMemoBillNumber")}</th>
                  <th scope="col" className="py-2 text-end font-medium">{t("rentBillExpected")}</th>
                </tr>
              </thead>
              <tbody>
                {bills.map((bill, index) => (
                  <tr key={bill.key} className="border-b last:border-0">
                    <td className="py-2 pe-2 tabular-nums text-muted-foreground">{index + 1}</td>
                    <td className="whitespace-nowrap py-2 pe-2 font-semibold">{bill.monthName}</td>
                    <td className="py-2 pe-2">
                      <span className="font-semibold">{bill.unitText}</span>
                      {marketId ? null : <span className="block text-xs text-muted-foreground">{bill.propertyName}</span>}
                    </td>
                    <td className="py-2 pe-2">
                      {bill.tenantName}
                      {bill.correction > 0 ? <span className="block text-xs text-warning">{t("rentBillRevisionLabel", { count: bill.correction })}</span> : null}
                    </td>
                    <td className="py-2 pe-2 tabular-nums">
                      {billNumber(bill) ?? <span className="text-xs text-muted-foreground">{t("readyBillsNewNumber")}</span>}
                    </td>
                    <td className="py-2 text-end font-medium tabular-nums">{formatTaka(bill.totalCents / 100, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("readyBillsEmpty")}</p>
        )}

        {partial.length ? (
          <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
            <p className="font-medium">{t("readyBillsPartial")}</p>
            <ul className="mt-1 list-disc ps-5">
              {partial.map((item) => (
                <li key={`${item.month}|${item.propertyName}|${item.unitText}`}>
                  <span className="font-semibold">{item.monthName}</span> · {item.unitText} · {item.tenantName} <span className="text-muted-foreground">({item.propertyName})</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      {/* The paper: every bill on its own sheet (A4), or its two copies on two A5 sheets. */}
      <div className="rent-bill-bulk">
        {bills.map((bill) => (
          <RentBillPaper key={bill.key} rows={bill.rows} correction={bill.correction} paper={paper}
            header={{
              ...header, month: bill.monthName, property: bill.propertyName, unit: bill.unitText, name: bill.tenantName,
              contact: bill.contact, billNumber: billNumber(bill) || "—",
            }} />
        ))}
      </div>
    </div>
  );
}
