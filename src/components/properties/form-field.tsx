"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export function FormField({
  label,
  htmlFor,
  required,
  className,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  required?: boolean;
  className?: string;
  // Small muted note under the label — e.g. a reference value the input's
  // own placeholder can't show (too long, or needs to stay visible while typing).
  hint?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const [error, setError] = useState<string | null>(null);

  function whatIsWrong(control: Control) {
    const { validity } = control;
    if (validity.customError) return control.validationMessage;
    if (validity.badInput) return t("fieldNumber");
    if (validity.valueMissing) return t(control instanceof HTMLInputElement && control.type !== "checkbox" || control instanceof HTMLTextAreaElement ? "fieldRequired" : "fieldChoose");
    if (control instanceof HTMLInputElement) {
      const isDate = control.type === "date";
      if (validity.rangeOverflow) return isDate ? t("fieldDateMax", { max: formatDate(new Date(control.max), locale) }) : t("fieldMax", { max: Number(control.max).toLocaleString("en-IN") });
      if (validity.rangeUnderflow) return isDate ? t("fieldDateMin", { min: formatDate(new Date(control.min), locale) }) : t("fieldMin", { min: Number(control.min).toLocaleString("en-IN") });
    }
    return t("fieldWrong");
  }

  // The browser's own message is in the browser's language and vanishes after a few seconds.
  // Ours is in the app's language, under the box, and stays until the box is changed.
  function onInvalid(event: FormEvent<HTMLDivElement>) {
    const control = event.target as Control;
    if (!control.validity) return;
    event.preventDefault();
    setError(whatIsWrong(control));
    // Stopping the browser's message also stops it from going to the first wrong box.
    const first = Array.from(control.form?.elements ?? []).find((el) => "validity" in el && el.tagName !== "FIELDSET" && !(el as Control).validity.valid);
    if (first === control) control.focus();
  }

  return (
    <div className={cn(error && "[&_input]:border-destructive [&_select]:border-destructive [&_textarea]:border-destructive", className)}
      onInvalidCapture={onInvalid} onInput={() => setError(null)} onClick={error ? () => setError(null) : undefined}>
      <Label htmlFor={htmlFor} className="mb-1.5 text-xs font-medium text-muted-foreground">
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      {hint ? <p className="mb-1.5 text-xs text-muted-foreground">{hint}</p> : null}
      {children}
      {error ? <p role="alert" className="mt-1 text-xs font-medium text-destructive">{error}</p> : null}
    </div>
  );
}
