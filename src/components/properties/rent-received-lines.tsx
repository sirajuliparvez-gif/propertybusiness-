"use client";

import { useLocale, useTranslations } from "next-intl";
import { Check } from "lucide-react";
import { dhakaISO } from "@/lib/dhaka-time";
import { formatDate, formatTaka, monthLabel } from "@/lib/format";
import { summarizeReceipts, type RentReceipt } from "@/lib/rent-cash";

// What arrived from this row in the selected month, and which month's rent each amount paid.
export function RentReceivedLines({ receipts }: { receipts: RentReceipt[] }) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  if (!receipts.length) return null;
  return (
    <ul className="space-y-0.5 text-xs font-medium text-success">
      {summarizeReceipts(receipts, dhakaISO).map((line) => (
        <li key={`${line.forMonth}-${line.paidOn.getTime()}`} className="flex items-start gap-1">
          <Check className="mt-0.5 size-3 shrink-0" />
          <span>{t("rentReceivedLine", { month: monthLabel(line.forMonth, locale), amount: formatTaka(line.amount, 2), date: formatDate(line.paidOn, locale) })}</span>
        </li>
      ))}
    </ul>
  );
}
