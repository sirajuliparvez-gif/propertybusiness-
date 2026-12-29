"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ExpenseForm } from "@/components/properties/expense-form";
import type { PropertyUnitOptions } from "@/lib/transactions-data";

// The menu's "add expense": a market's or the company office's expense, with its bill.
export function AddExpenseDialogGlobal({ properties, ownCategories, dismissTo, returnTo = "/transactions", label }: {
  properties: PropertyUnitOptions;
  ownCategories: string[];
  dismissTo?: string;
  // Where the form goes back to after saving.
  returnTo?: string;
  label?: string;
}) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const [open, setOpen] = useState(dismissTo != null);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next && dismissTo) router.replace(dismissTo, { scroll: false });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button size="sm" />}>
        <Plus className="size-3.5" />
        {label ?? t("addCompanyExpense")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{label ?? t("addCompanyExpense")}</DialogTitle>
        </DialogHeader>
        {open ? (
          <ExpenseForm properties={properties} returnTo={returnTo} ownCategories={ownCategories} onCancel={() => handleOpenChange(false)} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
