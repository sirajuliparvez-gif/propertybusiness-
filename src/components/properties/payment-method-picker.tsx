"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

// Every way money can come in, the same everywhere money is taken.
export const PAYMENT_METHODS = ["CASH", "BKASH", "NAGAD", "BANK", "BANK_CHECK", "OTHER"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: "paymentMethodCash",
  BKASH: "paymentMethodBkash",
  NAGAD: "paymentMethodNagad",
  BANK: "paymentMethodBank",
  BANK_CHECK: "paymentMethodBankCheck",
  OTHER: "paymentMethodOther",
};

export const isPaymentMethod = (value: unknown): value is PaymentMethod =>
  typeof value === "string" && (PAYMENT_METHODS as readonly string[]).includes(value);

// How the money came, as big buttons always in view, so bKash money is not left as cash by
// accident. With `name` the choice is posted with the form; without it the form posts it itself.
export function PaymentMethodPicker({ value, onChange, name, disabled = false, label, className }: {
  value: string;
  onChange: (method: PaymentMethod) => void;
  name?: string;
  disabled?: boolean;
  label?: string;
  className?: string;
}) {
  const t = useTranslations("Properties");
  const id = useId();
  return (
    <fieldset disabled={disabled} className={cn("grid min-w-0 gap-1.5", className)}>
      <legend className="mb-1.5 text-sm font-medium">{label ?? t("paymentMethod")}</legend>
      <div className="grid grid-cols-3 gap-1.5 min-[520px]:grid-cols-6">
        {PAYMENT_METHODS.map((method) => (
          <label key={method} htmlFor={`${id}-${method}`}
            className="flex min-h-10 cursor-pointer items-center justify-center rounded-lg border bg-background px-2 text-center text-sm font-medium leading-tight transition-colors hover:bg-muted has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring has-disabled:cursor-not-allowed has-disabled:opacity-60">
            <input id={`${id}-${method}`} type="radio" className="sr-only" name={name ?? `${id}-method`} value={method}
              checked={value === method} onChange={() => onChange(method)} />
            {t(PAYMENT_METHOD_LABELS[method])}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
