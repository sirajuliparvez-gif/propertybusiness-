"use client";

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { formatDate } from "@/lib/format";
import { reportDate } from "@/lib/report-format";

export function ReportPrintMetadata({ initialDate, locale, dateLabel, pageLabel, title, month, pageName = "monthlyRentReport", portrait = false, cover = false, ownDigits = false }: {
  initialDate: string;
  locale: string;
  dateLabel: string;
  pageLabel: string;
  title: string;
  month: string;
  // A4 upright instead of sideways.
  portrait?: boolean;
  // The first sheet is a cover (ReportCover): no page header or footer on it.
  cover?: boolean;
  // Page numbers in the reader's own digits and the date in full, like the rest of that report.
  ownDigits?: boolean;
  pageName?: "ownerReport" | "rentMonths" | "monthStory" | "monthlyMarketReport" | "monthlyRentReport" | "monthlyFinancialReport" | "monthlyUtilityReport" | "monthlySalaryReport" | "monthlyTransactionReport" | "rentArrearsReport" | "tenantHistoryReport";
}) {
  const [printDate, setPrintDate] = useState(initialDate);
  useEffect(() => {
    // Also handles keyboard printing after the page has remained open overnight.
    const updateDate = () => flushSync(() => setPrintDate(ownDigits ? reportDate(new Date(), locale) : formatDate(new Date(), locale)));
    window.addEventListener("beforeprint", updateDate);
    return () => window.removeEventListener("beforeprint", updateDate);
  }, [locale, ownDigits]);
  const counter = (name: string) => `counter(${name}${ownDigits && locale === "bn" ? ", bengali" : ""})`;
  return <>
    <p data-report-print-page={pageName}>{dateLabel}: {printDate}</p>
    <style>{`@media print {
      html:has([data-report-print-page="${pageName}"]) { page: ${pageName}; }
    }
    @page ${pageName} {
      size: A4 ${portrait ? "portrait" : "landscape"};
      margin: ${portrait ? "16mm 12mm" : "18mm 12mm"};
      @top-left { content: ${JSON.stringify(title)}; font-family: var(--font-sans), sans-serif; font-size: 10pt; font-weight: 600; color: #222; }
      @top-right { content: ${JSON.stringify(month)}; font-family: var(--font-sans), sans-serif; font-size: 10pt; color: #444; }
      @bottom-left { content: ${JSON.stringify(`${dateLabel}: ${printDate}`)}; font-family: var(--font-sans), sans-serif; font-size: 9pt; color: #444; }
      @bottom-right { content: ${JSON.stringify(`${pageLabel} `)} ${counter("page")} " / " ${counter("pages")}; font-family: var(--font-sans), sans-serif; font-size: 9pt; color: #444; }
    }${cover ? `
    @page ${pageName}:first {
      @top-left { content: none; } @top-right { content: none; } @bottom-left { content: none; } @bottom-right { content: none; }
    }` : ""}`}</style>
  </>;
}
