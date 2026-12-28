"use client";

import { useTransition, type FormEvent } from "react";
import { unstable_rethrow } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

// Sends a form to a server action without ever losing what was typed.
// - It is a submit handler, not a form `action`: React clears a form after its action runs.
// - A failure shows a message in Bengali and leaves the form open as it was, instead of
//   throwing the whole page onto the error screen.
// - A redirect (how most actions finish) still goes through as before. Finishing with a redirect
//   means it was saved, so `saved` is said then. An action that answers with a result instead
//   gives it to `onDone`, which says what happened.
type Saved = string | ((formData: FormData) => string);

export const isRedirect = (error: unknown) =>
  typeof error === "object" && error !== null && "digest" in error && String(error.digest).startsWith("NEXT_REDIRECT");

export function useSafeSubmit(saved?: Saved) {
  const t = useTranslations("Properties");
  const [isPending, startTransition] = useTransition();

  function run<T>(action: () => Promise<T>, onDone?: (result: T) => void, message?: string) {
    startTransition(async () => {
      try {
        const result = await action();
        onDone?.(result);
      } catch (error) {
        const said = message ?? (typeof saved === "string" ? saved : undefined);
        if (said && isRedirect(error)) toast.success(said);
        unstable_rethrow(error);
        toast.error(t("formSaveFailed"));
      }
    });
  }

  function onSubmit<T>(action: (formData: FormData) => Promise<T>, onDone?: (result: T) => void, message?: Saved) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const submitter = (event.nativeEvent as SubmitEvent).submitter ?? undefined;
      const formData = new FormData(event.currentTarget, submitter);
      const said = message ?? saved;
      run(() => action(formData), onDone, typeof said === "function" ? said(formData) : said);
    };
  }

  return { isPending, run, onSubmit };
}
