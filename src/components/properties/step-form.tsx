"use client";

import { useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type FormStep = {
  title: string;
  content: ReactNode;
  // Something still to be picked that is not a box the browser can check, in words.
  missing?: string | null;
};

const nothing = () => () => {};
const WRONG = "input:invalid, select:invalid, textarea:invalid";

// A long form in a few short steps. Every step stays in the page (only hidden), so nothing typed is
// lost and the whole form is sent at once. A step is left only when its own boxes are right.
export function StepForm({ steps, onSubmit, onChange, onCancel, submitLabel, isPending, children, className }: {
  steps: FormStep[];
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onChange?: () => void;
  onCancel?: () => void;
  submitLabel: string;
  isPending: boolean;
  // Shown under the last step: a question or a warning about the whole form.
  children?: ReactNode;
  className?: string;
}) {
  const t = useTranslations("Properties");
  const [step, setStep] = useState(0);
  // Before the page has woken up a press would send the bare form and lose what was typed.
  const awake = useSyncExternalStore(nothing, () => true, () => false);
  const panels = useRef<(HTMLElement | null)[]>([]);
  // Said only after "next" was pressed, not before anything was tried.
  const [asked, setAsked] = useState(false);
  const last = step === steps.length - 1;

  function show(index: number) {
    flushSync(() => { setStep(index); setAsked(false); });
    panels.current[index]?.focus({ preventScroll: true });
    panels.current[index]?.closest("form")?.scrollIntoView({ block: "nearest" });
  }

  // The first step up to `until` with something missing, opened and its boxes marked.
  function stopAtWrong(until: number) {
    for (let index = 0; index <= until; index += 1) {
      const wrong = Array.from(panels.current[index]?.querySelectorAll<HTMLInputElement>(WRONG) ?? []);
      if (!wrong.length && !steps[index].missing) continue;
      if (index !== step) show(index);
      setAsked(true);
      for (const control of wrong) {
        const more = control.closest("details");
        if (more) more.open = true;
        control.checkValidity();
      }
      return true;
    }
    return false;
  }

  return (
    <form
      noValidate
      onChange={onChange}
      onSubmit={(event) => {
        // Enter in an earlier step means "next", not "save".
        if (stopAtWrong(step) || !last) {
          event.preventDefault();
          if (!last && !panels.current[step]?.querySelector(WRONG) && !steps[step].missing) show(step + 1);
          return;
        }
        onSubmit(event);
      }}
      className={cn("flex min-w-0 flex-col gap-4", className)}
    >
      <ol className="flex gap-2">
        {steps.map((item, index) => (
          <li key={item.title} className="min-w-0 flex-1">
            <button type="button" disabled={index >= step} onClick={() => show(index)}
              aria-current={index === step ? "step" : undefined}
              className={cn("flex w-full flex-col items-start gap-1 border-t-4 pt-2 text-left text-xs sm:flex-row sm:items-center sm:gap-2 sm:text-sm",
                index <= step ? "border-primary" : "border-muted text-muted-foreground", index === step && "font-semibold")}>
              <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                index <= step ? "bg-primary text-primary-foreground" : "bg-muted")}>
                {index < step ? <Check className="size-3.5" /> : index + 1}
              </span>
              <span className="sm:truncate">{item.title}</span>
            </button>
          </li>
        ))}
      </ol>

      {steps.map((item, index) => (
        <section key={item.title} ref={(node) => { panels.current[index] = node; }} hidden={index !== step}
          tabIndex={-1} aria-label={item.title} className="min-w-0 outline-none">
          {item.content}
        </section>
      ))}

      {asked && steps[step].missing ? <p role="alert" className="text-sm font-medium text-destructive">{steps[step].missing}</p> : null}
      {last ? children : null}

      <div className="flex items-center gap-2">
        {step > 0 ? (
          <Button type="button" variant="outline" onClick={() => show(step - 1)}>
            <ArrowLeft className="size-4" />{t("stepBack")}
          </Button>
        ) : onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel}>{t("cancel")}</Button>
        ) : null}
        <Button key={last ? "save" : "next"} type="submit" className="ms-auto min-w-32" disabled={isPending || !awake}>
          {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
          {last ? submitLabel : t("stepNext")}
          {last ? null : <ArrowRight className="size-4" />}
        </Button>
      </div>
    </form>
  );
}

// The boxes nobody has to fill, folded away under one line.
export function MoreFields({ children, title }: { children: ReactNode; title?: string }) {
  const t = useTranslations("Properties");
  return (
    <details className="rounded-lg border px-3 py-2">
      <summary className="cursor-pointer py-1 text-sm font-medium">{title ?? t("addTenantMore")}</summary>
      <div className="mt-2 grid gap-3 pb-1 sm:grid-cols-2">{children}</div>
    </details>
  );
}
