"use client";

import { dhakaTodayISO } from "@/lib/dhaka-time";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { formatTaka, formatDate, monthLabel } from "@/lib/format";
import { recordPayrollPayment, recordOverduePayrollPayment } from "@/lib/actions/payroll";

type Mode = "cash" | "overdue";

export type OverdueMonth = {
  month: string;
  dueAmount: number;
  paidAmount: number;
  gap: number;
  pastDue?: boolean;
};

export function RecordPayrollPaymentDialog({
  propertyId,
  employeeId,
  defaultAmount,
  billingMonth,
  employeeName,
  initialMode = "cash",
  overdueMonths: owed = [],
  advanceMonths = [],
  settled = false,
  canPickMonth = true,
  returnTo,
  iconOnly = false,
  rowContent,
}: {
  propertyId: string | null;
  employeeId: string;
  defaultAmount: number;
  billingMonth?: string;
  employeeName?: string;
  initialMode?: Mode;
  overdueMonths?: OverdueMonth[];
  // Months not begun yet that can be paid ahead.
  advanceMonths?: OverdueMonth[];
  // This month is fully paid and nothing older is owed — a further payment
  // would double-count, so the button is not offered.
  settled?: boolean;
  // Paying one chosen month is not allowed while a staff member is switched off (see recordPayrollPayment).
  canPickMonth?: boolean;
  returnTo?: string;
  iconOnly?: boolean;
  rowContent?: React.ReactNode;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const { isPending, onSubmit } = useSafeSubmit((formData) => t("salarySavedToast", {
    name: employeeName ?? t("salary"), amount: formatTaka(Number(formData.get("amount"))),
  }));
  const [mode, setMode] = useState<Mode>(initialMode);
  const [method, setMethod] = useState("CASH");
  // Any month still owed can be paid on its own, without paying the older ones first.
  const owedMonths = billingMonth || !canPickMonth ? [] : owed;
  const aheadMonths = billingMonth || !canPickMonth ? [] : advanceMonths;
  const payableMonths = [...owedMonths, ...aheadMonths];
  // The newest month owed; with nothing owed, the next month to come.
  const firstChoice = owedMonths.at(-1) ?? aheadMonths[0];
  const [pickedMonth, setPickedMonth] = useState(firstChoice?.month ?? "");
  // The list can change under an open form (a month gets paid); never keep a month that is gone.
  const picked = payableMonths.find((m) => m.month === pickedMonth) ?? firstChoice;
  const isAhead = aheadMonths.some((m) => m.month === picked?.month);
  const monthName = (month: string) => aheadMonths.some((m) => m.month === month)
    ? `${monthLabel(month, locale)} (${t("salaryAdvance")})` : monthLabel(month, locale);
  const [amount, setAmount] = useState(String((picked ? picked.gap : defaultAmount) || ""));
  // Only months already late: this month's salary is not old due before its date.
  const overdueMonths = owed.filter((m) => m.pastDue !== false);
  const totalOverdueAmount = overdueMonths.reduce((sum, m) => sum + m.gap, 0);
  const [overdueAmount, setOverdueAmount] = useState(String(totalOverdueAmount || ""));
  const todayValue = dhakaTodayISO();

  if (settled) return null;

  return (
    <Dialog>
      <DialogTrigger
        render={
          rowContent ? (
            <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60" />
          ) : <Button
            type="button"
            variant="outline"
            size={iconOnly ? "icon-sm" : "sm"}
            title={iconOnly ? t("paySalary") : undefined}
          />
        }
      >
        {rowContent ?? (
          <>
            <Wallet className="size-3.5" />
            {iconOnly ? <span className="sr-only">{t("paySalary")}</span> : t("paySalary")}
          </>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{employeeName ? `${t("paySalary")} · ${employeeName}` : t("paySalary")}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={onSubmit(mode === "overdue" ? recordOverduePayrollPayment : recordPayrollPayment)}
          className="flex flex-col gap-3"
        >
          <input type="hidden" name="propertyId" value={propertyId ?? ""} />
          <input type="hidden" name="employeeId" value={employeeId} />
          <input type="hidden" name="method" value={method} />
          {returnTo ? <input type="hidden" name="returnTo" value={returnTo} /> : null}

          {billingMonth ? (
            <div className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">
              <input type="hidden" name="billingMonth" value={billingMonth} />
              <p className="font-medium">{t("payrollBillingMonth", { month: monthLabel(billingMonth, locale) })}</p>
              <p className="text-muted-foreground">{t("utilityRemainingDue", { amount: formatTaka(defaultAmount) })}</p>
            </div>
          ) : null}

          {!billingMonth && overdueMonths.length > 0 ? (
            <FormField label={t("payrollPaymentMode")} htmlFor="payrollModeTabs">
              <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)}>
                <TabsList className="h-8 w-full">
                  <TabsTrigger value="cash" className="flex-1 text-xs">
                    {t(payableMonths.length > 0 ? "payrollOneMonth" : "cashPayment")}
                  </TabsTrigger>
                  <TabsTrigger value="overdue" className="flex-1 text-xs">
                    {t("payrollSettleOverdue")}
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </FormField>
          ) : null}

          {mode === "cash" && picked ? (
            <FormField label={t("payrollMonthToPay")} htmlFor="payrollMonth" required>
              <input type="hidden" name="billingMonth" value={picked.month} />
              <Select
                value={picked.month}
                onValueChange={(v) => {
                  const next = payableMonths.find((m) => m.month === v);
                  if (!next) return;
                  setPickedMonth(next.month);
                  setAmount(String(next.gap));
                }}
                items={payableMonths.map((m) => ({ value: m.month, label: monthName(m.month) }))}
              >
                <SelectTrigger id="payrollMonth" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {payableMonths.map((m) => (
                    <SelectItem key={m.month} value={m.month}>
                      {monthName(m.month)} · {formatTaka(m.gap)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {isAhead ? t("salaryAdvanceHint", { month: monthLabel(picked.month, locale) }) : t("payrollOneMonthHint")}
              </p>
              {isAhead && owedMonths.length > 0 ? (
                <p className="text-xs font-medium text-warning">
                  {t("salaryAdvanceStillOwed", { amount: formatTaka(owedMonths.reduce((sum, m) => sum + m.gap, 0)) })}
                </p>
              ) : null}
            </FormField>
          ) : null}

          {mode === "overdue" ? (
            <div className="flex flex-col gap-2">
              <p className="text-xs text-muted-foreground">
                {t("overdueMonthsHint", { count: overdueMonths.length, total: formatTaka(totalOverdueAmount) })}
              </p>
              <ul className="flex max-h-32 flex-col gap-1 overflow-y-auto rounded-lg border p-2">
                {overdueMonths.map((m) => (
                  <li key={m.month} className="flex items-center justify-between text-xs">
                    <span className="font-mono text-muted-foreground">{formatDate(new Date(`${m.month}-01`), locale)}</span>
                    <span className="font-mono font-medium tabular-nums text-destructive">
                      {formatTaka(m.gap)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">{t("overdueOldestFirstHint")}</p>
            </div>
          ) : null}

          {mode === "overdue" ? (
            <FormField label={t("amount")} htmlFor="payrollOverdueAmount" required>
              <Input
                id="payrollOverdueAmount"
                name="amount"
                type="number"
                step="any"
                min={0}
                max={totalOverdueAmount}
                required
                value={overdueAmount}
                onChange={(e) => setOverdueAmount(e.target.value)}
              />
            </FormField>
          ) : (
            <FormField label={t("amount")} htmlFor="payrollAmount" required>
              <Input
                id="payrollAmount"
                name="amount"
                type="number"
                step="any"
                min={0}
                max={picked ? picked.gap : billingMonth ? defaultAmount : undefined}
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </FormField>
          )}

          <FormField label={t("payrollPaymentDate")} htmlFor="payrollDate" required>
            <Input id="payrollDate" name="date" type="date" max={dhakaTodayISO()} defaultValue={todayValue} required />
          </FormField>

          <FormField label={t("paymentMethod")} htmlFor="payrollMethod">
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
              <SelectTrigger id="payrollMethod" className="w-full">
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
            <Button type="submit" disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
