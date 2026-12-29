// What an expense was for. The list is kept here; a user can also write a name of their own, which
// is saved as typed and offered again next time. Each belongs to one of the two expense types the
// reports add up: repair, or office and other.

export const EXPENSE_CATEGORIES = {
  REPAIR: "MAINTENANCE_EXPENSE",
  ELECTRICAL: "MAINTENANCE_EXPENSE",
  PLUMBING: "MAINTENANCE_EXPENSE",
  HARDWARE: "MAINTENANCE_EXPENSE",
  LABOUR: "MAINTENANCE_EXPENSE",
  PAINT: "MAINTENANCE_EXPENSE",
  LIFT_GENERATOR: "MAINTENANCE_EXPENSE",
  FUEL: "OTHER",
  CLEANING: "OTHER",
  SECURITY: "OTHER",
  OFFICE_SUPPLIES: "OTHER",
  PRINTING: "OTHER",
  FOOD: "OTHER",
  TRANSPORT: "OTHER",
  PHONE_INTERNET: "OTHER",
  GOVT_FEE: "OTHER",
  LEGAL: "OTHER",
  BANK_CHARGE: "OTHER",
  DONATION: "OTHER",
  MISC: "OTHER",
} as const;

export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;
export type ExpenseType = (typeof EXPENSE_CATEGORIES)[ExpenseCategory];
export const EXPENSE_CATEGORY_KEYS = Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[];

// The form's choice that opens a box for a name of the user's own.
export const OWN_CATEGORY = "__own__";
export const OWN_CATEGORY_MAX = 40;

export const isListedCategory = (value: string | null | undefined): value is ExpenseCategory =>
  value != null && Object.hasOwn(EXPENSE_CATEGORIES, value);

// The posted choice, or null when nothing usable was chosen. A name of the user's own counts as other.
export function readExpenseCategory(choice: string | null, ownName: string | null): { category: string; type: ExpenseType } | null {
  const value = (choice === OWN_CATEGORY ? ownName : choice)?.replace(/\s+/g, " ").trim();
  if (!value || value === OWN_CATEGORY || value.length > OWN_CATEGORY_MAX) return null;
  return { category: value, type: isListedCategory(value) ? EXPENSE_CATEGORIES[value] : "OTHER" };
}

export function expenseCategoryLabel(t: (key: string) => string, category: string) {
  return isListedCategory(category) ? t(`expenseCategory_${category}`) : category;
}
