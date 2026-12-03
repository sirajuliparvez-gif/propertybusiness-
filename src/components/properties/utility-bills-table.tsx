"use client";

import type { UtilityType } from "@/generated/prisma/client";

import { useMemo, useState, useTransition } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Loader2, Printer, Search, Wallet } from "lucide-react";
import { Link } from "@/i18n/navigation";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FormField } from "@/components/properties/form-field";
import { formatTaka, formatDate } from "@/lib/format";
import { applyUtilityBillInstallment, remainingAmount } from "@/lib/payment-progress";
import { paymentMethodLabel } from "@/lib/payment-method";
import { cn } from "@/lib/utils";
import { payUtilityBill } from "@/lib/actions/utility-bills";
import { EditUtilityBillDialog } from "@/components/properties/edit-utility-bill-dialog";
import { DeleteUtilityBillButton } from "@/components/properties/delete-utility-bill-button";
import type { PaymentMethod } from "@/generated/prisma/enums";

type Filter = "all" | "unpaid" | "paid";
const ALL_PROPERTIES = "ALL";

export type UtilityBillRow = {
  id: string;
  type: UtilityType;
  dueDate: Date;
  // "YYYY-MM" the bill belongs to.
  month: string;
  // The unit's active lease, i.e. the tenant this bill is billed to (null for property-wide bills or an empty unit).
  tenantLeaseId?: string | null;
  amount: number;
  paidAmount: number;
  status: "PAID" | "UNPAID" | "PARTIAL";
  paidByCompany: boolean;
  paymentMethod: PaymentMethod | null;
  // How this bill's paidAmount actually broke down once settled — 0/0 while
  // still UNPAID. Lets the table show "tenant paid X, company covered Y"
  // instead of a single ambiguous total.
  collectedFromTenant: number;
  companyAbsorbedAmount: number;
  profitAmount: number;
  unitLabel: string | null;
  // What the edit dialog needs to move the bill to a different unit.
  unitId?: string | null;
  // Current tenant of the unit the bill is billed to (null for property-wide bills).
  tenantName?: string | null;
  propertyId: string;
  propertyName?: string;
  // Latest print of the bill, and the latest day tenant money came in for it.
  printedAt?: Date | null;
  receivedAt?: Date | null;
  meterReading?: number | null;
  meterLabel?: string | null;
  meterName?: string | null;
  previousMeterReading?: number | null;
  previousMeterReadingOverride?: number | null;
  consumptionUnits?: number | null;
};

// Where a bill's print button leads. A bill the tenant pays belongs on that tenant's statement (the month's rent, every
// bill still owing, and the balance), so it opens the tenant invoice for the bill's month with this bill highlighted.
// A bill the company bears itself, or one on a unit nobody rents, has no tenant to bill and keeps its own invoice.
export function utilityInvoiceHref(b: Pick<UtilityBillRow, "id" | "month" | "paidByCompany" | "tenantLeaseId">) {
  return b.tenantLeaseId && !b.paidByCompany
    ? `/tenants/${b.tenantLeaseId}/invoice?month=${b.month}&bill=${b.id}`
    : `/utility-bills/${b.id}/invoice`;
}

export const UTILITY_TYPE_LABEL_KEYS: Record<string, string> = {
  GAS: "utilityTypeGas",
  ELECTRICITY: "utilityTypeElectricity",
  WATER: "utilityTypeWater",
  WASTE: "utilityTypeWaste",
  SECURITY: "utilityTypeSecurity", SERVICE_TAX: "utilityTypeServiceTax",
  OTHER: "utilityTypeOther",
};

export function PayUtilityBillButton({
  billId,
  propertyId,
  type,
  amount,
  paidAmount = 0,
  paidByCompany,
  returnTo,
  iconOnly = false,
  variant = "button",
  rowContent,
  billLabel,
}: {
  billId: string;
  propertyId: string;
  type: UtilityType;
  amount: number;
  paidAmount?: number;
  paidByCompany: boolean;
  returnTo: string;
  iconOnly?: boolean;
  // "row": the whole trigger becomes a full-width tappable row (mobile list
  // pattern) rendering `rowContent` instead of the button label.
  variant?: "button" | "row";
  rowContent?: React.ReactNode;
  billLabel?: string;
}) {
  const t = useTranslations("Properties");
  const [isPending, startTransition] = useTransition();
  const [method, setMethod] = useState("CASH");
  const remaining = remainingAmount(amount, paidAmount);
  // Water is company policy: always the company's own cost, tenant never
  // pays — locked here too (not just the Add Bill form), same rule enforced
  // again server-side in payUtilityBill.
  const isWater = type === "WATER";
  const [companyCoversRest, setCompanyCoversRest] = useState(isWater || paidByCompany);
  const [tenantAmount, setTenantAmount] = useState(String(isWater || paidByCompany ? 0 : remaining));
  // No upper cap here — a tenant paying more than the remaining bill is real
  // company profit (see profitAmount below), not an input error.
  const tenantAmountNum = isWater ? 0 : Math.max(0, Number(tenantAmount) || 0);
  const { profitAmount, companyAmount, newPaidAmount } = applyUtilityBillInstallment({
    totalAmount: amount,
    alreadyPaid: paidAmount,
    tenantPaymentAmount: tenantAmountNum,
    companyCoversRest: isWater || companyCoversRest,
  });
  const remainingAfterPayment = remainingAmount(amount, newPaidAmount);

  return (
    <Dialog>
      <DialogTrigger
        render={
          variant === "row" ? (
            <button
              type="button"
              className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-muted/60"
            />
          ) : (
            <Button
              type="button"
              variant="outline"
              size={iconOnly ? "icon-sm" : "sm"}
              title={iconOnly ? t("payBill") : undefined}
            />
          )
        }
      >
        {variant === "row" ? (
          rowContent
        ) : (
          <>
            <Wallet className="size-3.5" />
            {iconOnly ? <span className="sr-only">{t("payBill")}</span> : t("payBill")}
          </>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("payBill")}</DialogTitle>
          {billLabel ? <p className="text-sm text-muted-foreground">{billLabel}</p> : null}
        </DialogHeader>
        <form
          action={(formData: FormData) => startTransition(() => payUtilityBill(formData))}
          className="flex flex-col gap-3"
        >
          <input type="hidden" name="billId" value={billId} />
          <input type="hidden" name="propertyId" value={propertyId} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <input type="hidden" name="method" value={method} />
          <input type="hidden" name="tenantAmount" value={tenantAmountNum} />
          <input
            type="hidden"
            name="companyCoversRest"
            value={isWater || companyCoversRest ? "true" : "false"}
          />
          <p className="text-sm text-muted-foreground">
            {t("utilityRemainingDue", { amount: formatTaka(remaining) })}
          </p>
          {isWater ? (
            <p className="rounded-lg border px-3 py-2 text-sm text-muted-foreground">
              {t("paidByCompanyWaterLocked")}
            </p>
          ) : (
            <>
              <FormField label={t("utilityCollectedFromTenant")} htmlFor="utilityTenantAmount">
                <Input
                  id="utilityTenantAmount"
                  type="number"
                  step="any"
                  min={0}
                  value={tenantAmount}
                  onChange={(e) => setTenantAmount(e.target.value)}
                />
              </FormField>
              <label
                htmlFor="utilityCompanyCoversRest"
                className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
              >
                <Checkbox
                  id="utilityCompanyCoversRest"
                  checked={companyCoversRest}
                  onCheckedChange={(checked) => setCompanyCoversRest(checked === true)}
                />
                {t("companyCoversRestLabel")}
              </label>
            </>
          )}
          <div className="rounded-lg border bg-muted/40 p-3">
            <p className="mb-2 text-sm font-semibold">{t("utilityPaymentPreview")}</p>
            <dl className="space-y-1.5 text-sm" aria-live="polite">
              <div className="flex justify-between gap-3">
                <dt>{t("utilityCollectedFromTenant")}</dt>
                <dd className="font-semibold tabular-nums">{formatTaka(tenantAmountNum)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>{t("utilityCompanyContribution")}</dt>
                <dd className="font-semibold tabular-nums">{formatTaka(companyAmount)}</dd>
              </div>
              <div className="flex justify-between gap-3 border-t pt-1.5">
                <dt>{t("utilityRemainingAfterPayment")}</dt>
                <dd className={cn("font-semibold tabular-nums", remainingAfterPayment > 0 && "text-destructive")}>
                  {formatTaka(remainingAfterPayment)}
                </dd>
              </div>
            </dl>
            {profitAmount > 0 ? (
              <p className="mt-2 text-xs text-success">
                {t("utilityProfitHint", { amount: formatTaka(profitAmount) })}
              </p>
            ) : null}
          </div>
          <FormField label={t("paymentMethod")} htmlFor="payMethod">
            <Select
              value={method}
              onValueChange={(v) => setMethod(v ?? "NONE")}
              items={[
                { value: "NONE", label: t("noPaymentRecord") },
                { value: "CASH", label: t("paymentMethodCash") },
                { value: "BKASH", label: t("paymentMethodBkash") },
                { value: "NAGAD", label: t("paymentMethodNagad") },
                { value: "BANK", label: t("paymentMethodBank") },
                { value: "OTHER", label: t("paymentMethodOther") },
              ]}
            >
              <SelectTrigger id="payMethod" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NONE">{t("noPaymentRecord")}</SelectItem>
                <SelectItem value="CASH">{t("paymentMethodCash")}</SelectItem>
                <SelectItem value="BKASH">{t("paymentMethodBkash")}</SelectItem>
                <SelectItem value="NAGAD">{t("paymentMethodNagad")}</SelectItem>
                <SelectItem value="BANK">{t("paymentMethodBank")}</SelectItem>
                <SelectItem value="OTHER">{t("paymentMethodOther")}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>
              {t("cancel")}
            </DialogClose>
            <Button type="submit" disabled={isPending || (tenantAmountNum <= 0 && companyAmount <= 0)}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t("payBill")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function UtilityBillsTable({
  bills,
  showPropertyColumn = false,
  unpaidOnly = false,
  allowPayment = true,
  propertyOptions,
  returnTo,
}: {
  bills: UtilityBillRow[];
  showPropertyColumn?: boolean;
  unpaidOnly?: boolean;
  allowPayment?: boolean;
  // Every property to offer in the filter. Without it the list is derived from
  // the bills themselves, so a property with no bills yet could not be picked.
  propertyOptions?: { id: string; name: string }[];
  // Overrides the default per-row returnTo (otherwise /utility-bills when
  // showPropertyColumn, else /properties/{propertyId}) — the Tenant Profile
  // page needs paying a bill to come back to itself instead of either default.
  returnTo?: string;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const [filter, setFilter] = useState<Filter>("all");
  const [propertyFilter, setPropertyFilter] = useState(ALL_PROPERTIES);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [query, setQuery] = useState("");

  const properties = useMemo(() => {
    if (!showPropertyColumn) return [];
    if (propertyOptions && propertyOptions.length > 0) return propertyOptions;
    const byId = new Map<string, string>();
    bills.forEach((b) => {
      if (b.propertyName && !byId.has(b.propertyId)) byId.set(b.propertyId, b.propertyName);
    });
    return Array.from(byId, ([id, name]) => ({ id, name }));
  }, [bills, showPropertyColumn, propertyOptions]);

  // Kept separate from `filtered` (which also applies the status chip) so the
  // footer's "total unpaid" tracks the property/date scope but doesn't
  // collapse to zero just because the "paid" chip happens to be selected.
  const byProperty = useMemo(
    () =>
      !showPropertyColumn || propertyFilter === ALL_PROPERTIES
        ? bills
        : bills.filter((b) => b.propertyId === propertyFilter),
    [bills, propertyFilter, showPropertyColumn]
  );

  const bySearch = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return byProperty;
    return byProperty.filter((b) =>
      `${b.propertyName ?? ""} ${b.unitLabel ?? ""} ${b.tenantName ?? ""}`.toLowerCase().includes(q)
    );
  }, [byProperty, query]);

  const byPropertyAndDate = useMemo(() => {
    if (!dateFrom && !dateTo) return bySearch;
    const rangeStart = dateFrom ? new Date(dateFrom) : null;
    const rangeEnd = dateTo ? new Date(dateTo) : null;
    if (rangeEnd) rangeEnd.setDate(rangeEnd.getDate() + 1); // inclusive of the "to" day
    return bySearch.filter((b) => {
      const due = new Date(b.dueDate);
      return (!rangeStart || due >= rangeStart) && (!rangeEnd || due < rangeEnd);
    });
  }, [bySearch, dateFrom, dateTo]);

  const filtered = useMemo(() => {
    if (filter === "unpaid") return byPropertyAndDate.filter((b) => b.status !== "PAID");
    if (filter === "paid") return byPropertyAndDate.filter((b) => b.status === "PAID");
    return byPropertyAndDate;
  }, [byPropertyAndDate, filter]);

  if (bills.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">{t(unpaidOnly ? "noUtilityArrears" : "noUtilityBills")}</p>;
  }

  const filters: { key: Filter; label: string }[] = [
    { key: "all", label: t("filterAll") },
    { key: "unpaid", label: t("filterUnpaid") },
    { key: "paid", label: t("filterPaid") },
  ];

  const totalUnpaid = byPropertyAndDate
    .filter((b) => b.status !== "PAID")
    .reduce((sum, b) => sum + Math.max(0, b.amount - b.paidAmount), 0);
  const leadingColSpan = showPropertyColumn ? 5 : 4;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!unpaidOnly && <div className="flex flex-wrap gap-1.5">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition-colors max-md:px-3.5 max-md:py-2",
                filter === f.key
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-input text-muted-foreground hover:bg-muted"
              )}
            >
              {f.label}
            </button>
          ))}
        </div>}

        <div className="flex flex-wrap items-center gap-2">
          {showPropertyColumn ? (
            <InputGroup className="h-8 w-64">
              <InputGroupAddon>
                <Search className="size-3.5 opacity-50" />
              </InputGroupAddon>
              <InputGroupInput
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("utilitySearchPlaceholder")}
                className="text-xs"
              />
            </InputGroup>
          ) : null}
          <Input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label={t("dateRangeFrom")}
            className="h-8 w-36 text-xs"
          />
          <span className="text-xs text-muted-foreground">–</span>
          <Input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label={t("dateRangeTo")}
            className="h-8 w-36 text-xs"
          />
          {dateFrom || dateTo ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-xs"
              onClick={() => {
                setDateFrom("");
                setDateTo("");
              }}
            >
              {t("clearDateRange")}
            </Button>
          ) : null}

          {showPropertyColumn && properties.length > 0 ? (
          <Select
            value={propertyFilter}
            onValueChange={(v) => setPropertyFilter(v ?? ALL_PROPERTIES)}
            items={[
              { value: ALL_PROPERTIES, label: t("allProperties") },
              ...properties.map((p) => ({ value: p.id, label: p.name })),
            ]}
          >
            <SelectTrigger className="h-8 w-48 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_PROPERTIES}>{t("allProperties")}</SelectItem>
              {properties.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          ) : null}
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t(unpaidOnly ? "noUtilityArrears" : "noUtilityBills")}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {showPropertyColumn ? <TableHead>{t("propertyLabel")}</TableHead> : null}
              <TableHead>{t("date")}</TableHead>
              <TableHead>{t("utilityType")}</TableHead>
              <TableHead>{t("unit")}</TableHead>
              <TableHead className="hidden xl:table-cell">{t("paymentMethod")}</TableHead>
              <TableHead className="text-right">{t(unpaidOnly ? "remaining" : "amount")}</TableHead>
              <TableHead>{t("status")}</TableHead>
              <TableHead className="hidden xl:table-cell">{t("utilityPrintedOn")}</TableHead>
              <TableHead className="hidden xl:table-cell">{t("utilityReceivedOn")}</TableHead>
              <TableHead className="text-right">{t("actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((b) => {
              const rowReturnTo =
                returnTo ?? (showPropertyColumn ? "/utility-bills" : `/properties/${b.propertyId}`);
              return (
              <TableRow key={b.id}>
                {showPropertyColumn ? (
                  <TableCell className="max-w-44 whitespace-normal font-medium">{b.propertyName ?? "—"}</TableCell>
                ) : null}
                <TableCell className="font-mono text-muted-foreground">{formatDate(b.dueDate, locale)}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-1.5">
                    {t(UTILITY_TYPE_LABEL_KEYS[b.type] ?? "utilityTypeOther")}
                    {b.paidByCompany ? (
                      <Badge variant="outline" className="text-[0.65rem] text-muted-foreground">
                        {t("paidByCompanyBadge")}
                      </Badge>
                    ) : null}
                  </div>
                  {b.type === "ELECTRICITY" && (b.meterReading != null || b.meterName || b.meterLabel) ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {b.meterName ?? b.meterLabel}{(b.meterName ?? b.meterLabel) && b.meterReading != null ? " · " : ""}{b.meterReading != null ? t("meterReadingCell", { reading: b.meterReading }) : ""}
                      {b.consumptionUnits != null ? " · " + t("consumptionCell", { units: b.consumptionUnits }) : ""}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell className="font-mono text-muted-foreground">
                  {b.unitLabel ?? "—"}
                  {b.tenantName ? <p className="font-sans text-xs">{b.tenantName}</p> : null}
                </TableCell>
                <TableCell className="hidden text-muted-foreground xl:table-cell">
                  {paymentMethodLabel(t, b.paymentMethod)}
                </TableCell>
                <TableCell className="text-right font-mono tabular-nums">
                  {unpaidOnly ? formatTaka(b.amount - b.paidAmount, 2) : formatTaka(b.amount)}
                  {!unpaidOnly && b.status === "PARTIAL" ? (
                    <p className="text-xs font-normal text-warning">
                      {t("utilityPaidOfTotal", { paid: formatTaka(b.paidAmount) })}
                    </p>
                  ) : null}
                  {b.companyAbsorbedAmount > 0 ? (
                    <p className="text-xs font-normal text-muted-foreground">
                      {t("companyAbsorbedNote", { amount: formatTaka(b.companyAbsorbedAmount) })}
                    </p>
                  ) : null}
                  {b.profitAmount > 0 ? (
                    <p className="text-xs font-normal text-success">
                      {t("companyProfitNote", { amount: formatTaka(b.profitAmount) })}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell>
                  <Badge
                    className={cn(
                      "border-transparent",
                      b.status === "PAID"
                        ? "bg-success/15 text-success"
                        : b.status === "PARTIAL"
                          ? "bg-warning/15 text-warning"
                          : "bg-destructive/15 text-destructive"
                    )}
                  >
                    {b.status === "PAID" ? t("paid") : b.status === "PARTIAL" ? t("pending") : t("billStatusUnpaid")}
                  </Badge>
                </TableCell>
                <TableCell className="hidden font-mono text-muted-foreground xl:table-cell">{b.printedAt ? formatDate(b.printedAt, locale) : "—"}</TableCell>
                <TableCell className="hidden font-mono text-muted-foreground xl:table-cell">{b.receivedAt ? formatDate(b.receivedAt, locale) : "—"}</TableCell>
                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <Button
                      variant="outline"
                      size="icon-sm"
                      title={t("invoicePrint")}
                      render={<Link href={utilityInvoiceHref(b)} />}
                      nativeButton={false}
                      className="border-primary/40 text-primary hover:bg-primary/10"
                    >
                      <Printer className="size-3.5" />
                      <span className="sr-only">{t("invoicePrint")}</span>
                    </Button>
                    {b.type === "SERVICE_TAX" ? null : <EditUtilityBillDialog bill={b} returnTo={rowReturnTo} />}
                    {allowPayment && b.status !== "PAID" ? (
                      <PayUtilityBillButton
                        billId={b.id}
                        propertyId={b.propertyId}
                        type={b.type}
                        amount={b.amount}
                        paidAmount={b.paidAmount}
                        paidByCompany={b.paidByCompany}
                        returnTo={rowReturnTo}
                        iconOnly={showPropertyColumn}
                      />
                    ) : null}
                    {b.status !== "PAID" ? (
                      <DeleteUtilityBillButton
                        serviceTax={b.type === "SERVICE_TAX"}
                        billId={b.id}
                        propertyId={b.propertyId}
                        paidAmount={b.paidAmount}
                        returnTo={rowReturnTo}
                      />
                    ) : null}
                  </div>
                </TableCell>
              </TableRow>
              );
            })}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={leadingColSpan} className="text-right text-muted-foreground">
                {t("totalUnpaid")}
              </TableCell>
              <TableCell className="text-right font-mono font-semibold tabular-nums">
                {formatTaka(totalUnpaid, unpaidOnly ? 2 : 0)}
              </TableCell>
              <TableCell />
              <TableCell />
              <TableCell />
              <TableCell />
            </TableRow>
          </TableFooter>
        </Table>
      )}
    </div>
  );
}
