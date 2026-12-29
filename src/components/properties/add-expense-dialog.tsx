"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Link } from "@/i18n/navigation";
import { ExpenseForm } from "@/components/properties/expense-form";

// A market's own "add expense" button: the expense and its bill, for this market.
export function AddExpenseDialog({
  propertyId,
  units,
  ownCategories,
}: {
  propertyId: string;
  units: { id: string; label: string; unitTypeLabel: string }[];
  ownCategories: string[];
}) {
  const t = useTranslations("Properties");
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <Plus className="size-3.5" />
        {t("addExpense")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("addExpense")}</DialogTitle>
        </DialogHeader>
        <Link href="/transactions/vouchers?add=expense" className="-mt-2 text-sm text-primary hover:underline">{t("expenseNotForMarket")}</Link>
        {open ? (
          <ExpenseForm
            properties={[{ id: propertyId, name: "", units }]}
            fixedPropertyId={propertyId}
            ownCategories={ownCategories}
            returnTo={`/properties/${propertyId}`}
            onCancel={() => setOpen(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
