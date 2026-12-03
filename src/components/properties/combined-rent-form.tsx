"use client";

import { useRef, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { recordCombinedRentPayment } from "@/lib/actions/combined-rent";
import type { CombinedDueLine } from "@/lib/combined-rent-data";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { formatTaka, monthLabel } from "@/lib/format";
import { receiptAttempt, type ReceiptAttempt } from "@/lib/receipt-request";

const keyOf = (line: CombinedDueLine) => line.billId ?? `${line.leaseId}|${line.month}`;
const toCents = (value: string) => (/^\d+(\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 100) : NaN);

export function CombinedRentForm({ leaseId, month, lines }: { leaseId: string; month: string; lines: CombinedDueLine[] }) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const today = dhakaTodayISO();
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState("CASH");
  const [skipped, setSkipped] = useState<string[]>([]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const request = useRef<ReceiptAttempt | null>(null);

  const amountOf = (line: CombinedDueLine) => amounts[keyOf(line)] ?? String(line.remainingCents / 100);
  const chosen = lines.filter((line) => !skipped.includes(keyOf(line)));
  const valid = (line: CombinedDueLine) => toCents(amountOf(line)) > 0 && toCents(amountOf(line)) <= line.remainingCents;
  const ready = chosen.length > 0 && chosen.every(valid) && Boolean(date) && date <= today;
  const total = chosen.reduce((sum, line) => sum + (valid(line) ? toCents(amountOf(line)) : 0), 0) / 100;
  const months = [...new Set(lines.map((line) => line.month))];
  const charges = {
    ELECTRICITY: t("utilityTypeElectricity"), GAS: t("utilityTypeGas"), WATER: t("utilityTypeWater"),
    WASTE: t("utilityTypeWaste"), SECURITY: t("utilityTypeSecurity"), OTHER: t("cashMemoOtherCharges"),
  };
  const chargeOf = (line: CombinedDueLine) => line.type
    ? `${charges[line.type]}${line.meterName ? ` · ${line.meterName}` : ""}` : t("invoiceRentLabel");
  const methods = [
    { value: "CASH", label: t("paymentMethodCash") },
    { value: "BKASH", label: t("paymentMethodBkash") },
    { value: "NAGAD", label: t("paymentMethodNagad") },
    { value: "BANK", label: t("paymentMethodBank") },
    { value: "BANK_CHECK", label: t("paymentMethodBankCheck") },
    { value: "OTHER", label: t("paymentMethodOther") },
  ];

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || isPending) return;
        const data = new FormData();
        data.set("tenantLeaseId", leaseId);
        data.set("month", month);
        data.set("date", date);
        data.set("method", method);
        data.set("selection", JSON.stringify(chosen.map((line) => ({
          leaseId: line.leaseId, month: line.month, billId: line.billId, amount: amountOf(line), remainingCents: line.remainingCents,
        }))));
        request.current = receiptAttempt(data, request.current);
        data.set("receiptRequestId", request.current.id);
        startTransition(async () => {
          try {
            const result = await recordCombinedRentPayment(data);
            if (result?.reason === "changed") {
              toast.error(t("togetherChanged"));
              router.refresh();
            } else if (result?.reason === "invalid") {
              toast.error(t("togetherInvalid"));
            }
          } catch (error) {
            if (error && typeof error === "object" && "digest" in error) throw error;
            toast.error(t("receiptRetrySame"));
          }
        });
      }}
    >
      <p className="text-sm text-muted-foreground">{t("togetherHint")}</p>
      {months.map((monthKey) => (
        <Card key={monthKey} className="p-0">
          <CardContent className="p-0">
            <h2 className="border-b bg-muted/50 px-3 py-2 text-sm font-semibold">{monthLabel(monthKey, locale)}</h2>
            <ul className="divide-y">
              {lines.filter((line) => line.month === monthKey).map((line) => {
                const key = keyOf(line);
                const on = !skipped.includes(key);
                return (
                  <li key={key} className="flex items-center gap-3 px-3 py-2">
                    <label className="flex min-w-0 flex-1 items-center gap-3 font-mono text-base font-medium">
                      <Checkbox className="size-5" checked={on}
                        onCheckedChange={(checked) => setSkipped((list) => checked ? list.filter((item) => item !== key) : [...list, key])} />
                      <span className="flex flex-col">
                        {line.unitLabel}
                        <span className="font-sans text-xs font-normal text-muted-foreground">{chargeOf(line)}</span>
                      </span>
                    </label>
                    <Input type="number" inputMode="decimal" step="0.01" min="0.01" max={line.remainingCents / 100}
                      aria-label={`${line.unitLabel} · ${chargeOf(line)} · ${monthLabel(monthKey, locale)}`}
                      aria-invalid={on && !valid(line)} disabled={!on} value={amountOf(line)}
                      onChange={(event) => setAmounts((values) => ({ ...values, [key]: event.target.value }))}
                      className="w-32 text-right font-mono" />
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      ))}
      <div className="flex items-center justify-between rounded-lg bg-primary/10 px-3 py-2.5 font-semibold" role="status">
        <span>{t("togetherTotal")}</span>
        <span className="font-mono text-lg tabular-nums">{formatTaka(total, 2)}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t("paymentDate")}
          <Input type="date" max={today} value={date} onChange={(event) => setDate(event.target.value)} required />
        </label>
        <div className="flex flex-col gap-1 text-sm font-medium">
          <span id="togetherMethodLabel">{t("paymentMethod")}</span>
          <Select value={method} onValueChange={(value) => setMethod(value ?? "CASH")} items={methods}>
            <SelectTrigger className="w-full" aria-labelledby="togetherMethodLabel"><SelectValue /></SelectTrigger>
            <SelectContent>
              {methods.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      <Button type="submit" size="lg" disabled={!ready || isPending}>
        {t("togetherSave", { amount: formatTaka(total, 2) })}
      </Button>
    </form>
  );
}
