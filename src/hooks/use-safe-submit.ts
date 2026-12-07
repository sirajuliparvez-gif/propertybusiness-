"use client";

import { useTransition, type FormEvent } from "react";
import { unstable_rethrow } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

// Sends a form to a server action without ever losing what was typed.
// - It is a submit handler, not a form `action`: React clears a form after its action runs.
// - A failure shows a message in Bengali and leaves the form open as it was, instead of
//   throwing the whole page onto the error screen.
// - A redirect (how most actions finish) still goes through as before.
export function useSafeSubmit() {
  const t = useTranslations("Properties");
  const [isPending, startTransition] = useTransition();

  function run<T>(action: () => Promise<T>, onDone?: (result: T) => void) {
    startTransition(async () => {
      try {
        const result = await action();
        onDone?.(result);
      } catch (error) {
        unstable_rethrow(error);
        toast.error(t("formSaveFailed"));
      }
    });
  }

  function onSubmit<T>(action: (formData: FormData) => Promise<T>, onDone?: (result: T) => void) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const submitter = (event.nativeEvent as SubmitEvent).submitter ?? undefined;
      const formData = new FormData(event.currentTarget, submitter);
      run(() => action(formData), onDone);
    };
  }

  return { isPending, run, onSubmit };
}
