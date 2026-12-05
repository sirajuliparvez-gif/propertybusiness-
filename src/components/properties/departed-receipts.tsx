"use client";

import { useTranslations } from "next-intl";
import { RentReceivedLines } from "@/components/properties/rent-received-lines";
import { Link } from "@/i18n/navigation";
import type { RentCollectionData } from "@/lib/tenants-data";

// Tenants who have left have no rent row, but their money is in the month's total.
export function DepartedReceipts({ receipts }: { receipts: RentCollectionData["departedReceipts"] }) {
  const t = useTranslations("Properties");
  if (!receipts.length) return null;
  const leases = [...new Set(receipts.map((receipt) => receipt.leaseId))];
  return (
    <div className="rounded-lg border px-3 py-2">
      <p className="text-sm font-medium">{t("rentReceivedLeft")}</p>
      <ul className="divide-y">
        {leases.map((leaseId) => {
          const own = receipts.filter((receipt) => receipt.leaseId === leaseId);
          return (
            <li key={leaseId} className="py-2">
              <Link href={`/tenants/${leaseId}`} className="text-sm hover:underline">{own[0].tenantName} · {own[0].unitLabel}</Link>
              <RentReceivedLines receipts={own} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
