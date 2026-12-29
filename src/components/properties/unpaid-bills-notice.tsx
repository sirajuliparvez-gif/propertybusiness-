"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { unpaidBillTotal } from "@/lib/actions/units";
import { formatTaka } from "@/lib/format";

// Shown in the "moved out" forms, whose dues are rent only: a tenant can have paid all rent and
// still owe a utility bill, and the deposit is about to be handed back. `left`: they are gone
// already, and their bills are paid from the list on their own page.
export function UnpaidBillsNotice({ leaseIds, left = false }: { leaseIds: string[]; left?: boolean }) {
  const t = useTranslations("Properties");
  const [amount, setAmount] = useState(0);
  const ids = leaseIds.join(",");

  useEffect(() => {
    let shown = true;
    // Only a reminder, so a failed read leaves the form as it is.
    unpaidBillTotal(ids.split(",")).then((total) => { if (shown) setAmount(total); }, () => {});
    return () => { shown = false; };
  }, [ids]);

  if (amount <= 0) return null;
  return (
    <div role="alert" className="rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
      <p className="font-semibold">{t("moveOutBillsOwed", { amount: formatTaka(amount) })}</p>
      <p className="text-muted-foreground">{t(left ? "depositBillsOwedHint" : "moveOutBillsOwedHint")}</p>
    </div>
  );
}
