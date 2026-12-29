"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/properties/form-field";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_KEYS, OWN_CATEGORY, OWN_CATEGORY_MAX, type ExpenseType } from "@/lib/expense-category";

const GROUPS: { type: ExpenseType; label: string }[] = [
  { type: "MAINTENANCE_EXPENSE", label: "expenseCategoryGroupRepair" },
  { type: "OTHER", label: "expenseCategoryGroupOther" },
];

// The kind of expense: the app's list, the names written before, or a new name. Posts
// `expenseCategory` and, for a new name, `ownCategory`.
export function ExpenseCategoryField({ id, ownCategories, defaultValue = "", emptyLabel, className }: {
  id: string;
  ownCategories: string[];
  defaultValue?: string;
  // An older expense has no category yet; it may stay that way, under the name it shows now.
  emptyLabel?: string;
  className?: string;
}) {
  const t = useTranslations("Properties");
  const [value, setValue] = useState(defaultValue);
  const own = defaultValue && !(defaultValue in EXPENSE_CATEGORIES) && !ownCategories.includes(defaultValue) ? [defaultValue, ...ownCategories] : ownCategories;
  return (
    <div className={className}>
      <FormField label={t("category")} htmlFor={id} required={emptyLabel == null}>
        <select id={id} name="expenseCategory" required={emptyLabel == null} value={value} onChange={(event) => setValue(event.target.value)}
          className="h-10 w-full min-w-0 rounded-lg border bg-background px-2 text-sm font-medium">
          <option value="">{emptyLabel ?? t("expenseCategoryChoose")}</option>
          {own.length ? (
            <optgroup label={t("expenseCategoryGroupOwn")}>
              {own.map((name) => <option key={name} value={name}>{name}</option>)}
            </optgroup>
          ) : null}
          {GROUPS.map((group) => (
            <optgroup key={group.type} label={t(group.label)}>
              {EXPENSE_CATEGORY_KEYS.filter((key) => EXPENSE_CATEGORIES[key] === group.type).map((key) => (
                <option key={key} value={key}>{t(`expenseCategory_${key}`)}</option>
              ))}
            </optgroup>
          ))}
          <option value={OWN_CATEGORY}>{t("expenseCategoryWriteOwn")}</option>
        </select>
      </FormField>
      {value === OWN_CATEGORY ? (
        <FormField label={t("expenseCategoryOwnName")} htmlFor={`${id}-own`} required className="mt-2">
          <Input id={`${id}-own`} name="ownCategory" maxLength={OWN_CATEGORY_MAX} required autoFocus autoComplete="off" placeholder={t("expenseCategoryOwnPlaceholder")} />
        </FormField>
      ) : null}
    </div>
  );
}
