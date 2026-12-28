"use client";

import { useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Plus, Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormField } from "@/components/properties/form-field";
import { DocumentUploadField } from "@/components/properties/document-upload-field";
import { PaymentMethodPicker } from "@/components/properties/payment-method-picker";
import { addExpense } from "@/lib/actions/expenses";
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { formatTaka } from "@/lib/format";
import { lineCents, MAX_VOUCHER_ITEMS, parseVoucherItems } from "@/lib/expense-voucher";

const NONE_VALUE = "NONE";
const COMPANY_EXPENSE_VALUE = "COMPANY";

export type ExpenseProperty = { id: string; name: string; units: { id: string; label: string; unitTypeLabel: string }[] };
type Row = { key: number; description: string; quantity: string; unitPrice: string };

const emptyRow = (key: number): Row => ({ key, description: "", quantity: "", unitPrice: "" });

// The one form for an expense, saved together with its bill (voucher): who was paid and, line by
// line, what for. On a market's page the market is fixed; elsewhere it is picked here, or the
// company office.
export function ExpenseForm({ properties, fixedPropertyId, returnTo, defaultType = "MAINTENANCE_EXPENSE", onCancel }: {
  properties: ExpenseProperty[];
  fixedPropertyId?: string;
  returnTo?: string;
  defaultType?: "MAINTENANCE_EXPENSE" | "OTHER";
  onCancel: () => void;
}) {
  const t = useTranslations("Properties");
  const id = useId();
  const [propertyId, setPropertyId] = useState(fixedPropertyId ?? COMPANY_EXPENSE_VALUE);
  const [type, setType] = useState(defaultType);
  const [unitId, setUnitId] = useState(NONE_VALUE);
  const [method, setMethod] = useState("CASH");
  const [rows, setRows] = useState<Row[]>([emptyRow(0)]);

  const units = useMemo(() => properties.find((p) => p.id === propertyId)?.units ?? [], [properties, propertyId]);
  const parsed = parseVoucherItems(rows);
  const hasLines = parsed.ok && parsed.items.length > 0;
  const { isPending, onSubmit } = useSafeSubmit((formData) => t("expenseSavedToast", {
    amount: formatTaka(parsed.ok && hasLines ? parsed.items.reduce((sum, item) => sum + lineCents(item.quantity, item.unitPrice), 0) / 100 : Number(formData.get("amount"))),
  }));
  const lineError = parsed.ok ? null : t(`expenseVoucherError_${parsed.error}`);

  function setRow(key: number, field: "description" | "quantity" | "unitPrice", value: string) {
    setRows((all) => all.map((row) => (row.key === key ? { ...row, [field]: value } : row)));
  }
  function removeRow(key: number) {
    setRows((all) => (all.length > 1 ? all.filter((row) => row.key !== key) : [emptyRow(key + 1)]));
  }
  function rowTotal(row: Row) {
    const one = parseVoucherItems([row]);
    return one.ok && one.items[0] ? lineCents(one.items[0].quantity, one.items[0].unitPrice) / 100 : null;
  }

  return (
    <form onSubmit={onSubmit(addExpense)} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="propertyId" value={propertyId === COMPANY_EXPENSE_VALUE ? "" : propertyId} />
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="unitId" value={unitId === NONE_VALUE ? "" : unitId} />
      {returnTo ? <input type="hidden" name="returnTo" value={returnTo} /> : null}

      {fixedPropertyId ? null : (
        <FormField label={t("propertyLabel")} htmlFor={`${id}-property`} required className="sm:col-span-2">
          <Select
            value={propertyId}
            onValueChange={(v) => { setPropertyId(v ?? COMPANY_EXPENSE_VALUE); setUnitId(NONE_VALUE); }}
            items={[
              { value: COMPANY_EXPENSE_VALUE, label: t("companyOfficeExpenseOption") },
              ...properties.map((p) => ({ value: p.id, label: p.name })),
            ]}
          >
            <SelectTrigger id={`${id}-property`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={COMPANY_EXPENSE_VALUE}>{t("companyOfficeExpenseOption")}</SelectItem>
              {properties.map((p) => (
                <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      )}

      <FormField label={t("category")} htmlFor={`${id}-type`} required>
        <Select
          value={type}
          onValueChange={(v) => setType((v as "MAINTENANCE_EXPENSE" | "OTHER") ?? "OTHER")}
          items={[
            { value: "MAINTENANCE_EXPENSE", label: t("expenseTypeMaintenance") },
            { value: "OTHER", label: t("expenseTypeOther") },
          ]}
        >
          <SelectTrigger id={`${id}-type`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="MAINTENANCE_EXPENSE">{t("expenseTypeMaintenance")}</SelectItem>
            <SelectItem value="OTHER">{t("expenseTypeOther")}</SelectItem>
          </SelectContent>
        </Select>
      </FormField>
      <FormField label={t("date")} htmlFor={`${id}-date`} required>
        <Input id={`${id}-date`} name="date" type="date" max={dhakaTodayISO()} defaultValue={dhakaTodayISO()} required />
      </FormField>

      {propertyId !== COMPANY_EXPENSE_VALUE && units.length ? (
        <FormField label={t("unitOptional")} htmlFor={`${id}-unit`} className="sm:col-span-2">
          <Select
            value={unitId}
            onValueChange={(v) => setUnitId(v ?? NONE_VALUE)}
            items={[
              { value: NONE_VALUE, label: t("noSpecificUnit") },
              ...units.map((u) => ({ value: u.id, label: `${u.label} · ${u.unitTypeLabel}` })),
            ]}
          >
            <SelectTrigger id={`${id}-unit`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE_VALUE}>{t("noSpecificUnit")}</SelectItem>
              {units.map((u) => (
                <SelectItem key={u.id} value={u.id}>{u.label} · {u.unitTypeLabel}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      ) : null}

      <FormField label={t("expenseWhatFor")} htmlFor={`${id}-notes`} required className="sm:col-span-2">
        <Textarea id={`${id}-notes`} name="notes" rows={2} required
          placeholder={t(type === "OTHER" ? "expenseNotePlaceholderOther" : "expenseNotePlaceholderMaintenance")} />
      </FormField>

      <FormField label={t("expensePayeeName")} htmlFor={`${id}-payee`}>
        <Input id={`${id}-payee`} name="payeeName" autoComplete="off" placeholder={t("expensePayeePlaceholder")} />
      </FormField>
      <FormField label={t("expensePayeePhone")} htmlFor={`${id}-payee-phone`}>
        <Input id={`${id}-payee-phone`} name="payeeContact" inputMode="tel" autoComplete="off" />
      </FormField>

      <fieldset className="grid min-w-0 gap-2 rounded-lg border p-3 sm:col-span-2">
        <legend className="px-1 text-sm font-semibold">{t("expenseItemsTitle")}</legend>
        <p className="text-xs text-muted-foreground">{t("expenseItemsHint")}</p>
        <div className="hidden grid-cols-[1fr_4.5rem_6.5rem_6rem_2rem] gap-2 text-xs text-muted-foreground sm:grid">
          <span>{t("expenseItemName")}</span>
          <span>{t("expenseItemQuantity")}</span>
          <span>{t("expenseItemPrice")}</span>
          <span className="text-end">{t("expenseItemTotal")}</span>
          <span />
        </div>
        {rows.map((row, index) => {
          const total = rowTotal(row);
          return (
            <div key={row.key} className="grid grid-cols-[1fr_4.5rem_6.5rem_2rem] items-center gap-2 sm:grid-cols-[1fr_4.5rem_6.5rem_6rem_2rem]">
              <Input name="itemDescription" aria-label={`${t("expenseItemName")} ${index + 1}`} value={row.description}
                placeholder={index === 0 ? t("expenseItemNamePlaceholder") : undefined}
                onChange={(e) => setRow(row.key, "description", e.target.value)} className="col-span-4 sm:col-span-1" />
              <Input name="itemQuantity" aria-label={`${t("expenseItemQuantity")} ${index + 1}`} value={row.quantity} inputMode="decimal"
                placeholder="1" onChange={(e) => setRow(row.key, "quantity", e.target.value)} />
              <Input name="itemPrice" aria-label={`${t("expenseItemPrice")} ${index + 1}`} value={row.unitPrice} inputMode="decimal"
                onChange={(e) => setRow(row.key, "unitPrice", e.target.value)} />
              <span className="text-end text-sm tabular-nums text-muted-foreground max-sm:hidden">{total != null ? formatTaka(total, 2) : "—"}</span>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t("expenseItemRemove")} onClick={() => removeRow(row.key)}>
                <X className="size-3.5" />
              </Button>
            </div>
          );
        })}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="outline" size="sm" disabled={rows.length >= MAX_VOUCHER_ITEMS}
            onClick={() => setRows((all) => [...all, emptyRow(Math.max(...all.map((row) => row.key)) + 1)])}>
            <Plus className="size-3.5" />
            {t("expenseItemAdd")}
          </Button>
          {hasLines && parsed.ok ? (
            <p className="text-sm font-semibold">{t("expenseItemsSum")} <span className="tabular-nums">{formatTaka(parsed.totalCents / 100, 2)}</span></p>
          ) : null}
        </div>
        {lineError ? <p role="alert" className="text-sm text-destructive">{lineError}</p> : null}
      </fieldset>

      {hasLines ? null : (
        <FormField label={t("amount")} htmlFor={`${id}-amount`} required>
          <Input id={`${id}-amount`} name="amount" type="number" step="any" min={0} required />
        </FormField>
      )}
      <FormField label={t("expenseReceiptPhoto")} htmlFor={`${id}-receipt`} className={hasLines ? "sm:col-span-2" : undefined}>
        <DocumentUploadField urlFieldName="receiptUrl" typeFieldName="receiptFileType" label={t("expenseReceiptUpload")} />
      </FormField>

      <PaymentMethodPicker name="method" value={method} onChange={setMethod} label={t("expensePaidHow")} className="sm:col-span-2" />

      <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
        <Button type="button" variant="ghost" onClick={onCancel}>{t("cancel")}</Button>
        <Button type="submit" variant="outline" disabled={isPending || Boolean(lineError)}>
          {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
          {t("save")}
        </Button>
        <Button type="submit" name="after" value="print" disabled={isPending || Boolean(lineError)}>
          {isPending ? <Loader2 className="size-4 animate-spin" /> : <Printer className="size-3.5" />}
          {t("expenseSaveAndPrint")}
        </Button>
      </div>
    </form>
  );
}
