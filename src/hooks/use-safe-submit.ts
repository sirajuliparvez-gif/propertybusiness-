"use client";

import { useRef, useTransition, type FormEvent } from "react";
import { unstable_rethrow } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { isRedirect, redirectMeansSaved } from "@/lib/action-redirect";
import { receiptAttempt, type ReceiptAttempt } from "@/lib/receipt-request";

// Sends a form to a server action without ever losing what was typed.
// - It is a submit handler, not a form `action`: React clears a form after its action runs.
// - A failure shows a message in Bengali and leaves the form open as it was, instead of
//   throwing the whole page onto the error screen.
// - A redirect (how most actions finish) still goes through as before. Finishing with a redirect
//   means it was saved, so `saved` is said then (not when it sent the person to the login or the
//   admin-only page). An action that answers with a result instead
//   gives it to `onDone`, which says what happened.
// - With `once` (forms that write money, whose action uses saveOnce) the form sends a `requestId`.
//   It stays the same until an answer comes, so pressing save again after the connection dropped
//   does not write the money twice.
type Saved = string | ((formData: FormData) => string);

export function useSafeSubmit(saved?: Saved, once = false) {
  const t = useTranslations("Properties");
  const [isPending, startTransition] = useTransition();
  const attempt = useRef<ReceiptAttempt | null>(null);
  // Two presses can land before the button greys out; the second one is ignored.
  const sending = useRef(false);

  function run<T>(action: () => Promise<T>, onDone?: (result: T) => void, message?: string) {
    if (sending.current) return;
    sending.current = true;
    startTransition(async () => {
      try {
        const result = await action();
        attempt.current = null;
        onDone?.(result);
      } catch (error) {
        if (isRedirect(error)) attempt.current = null;
        const said = message ?? (typeof saved === "string" ? saved : undefined);
        if (said && redirectMeansSaved(error)) toast.success(said);
        unstable_rethrow(error);
        // An error the server sent has a digest; without one, no answer came at all.
        const noAnswer = once && !(typeof error === "object" && error !== null && "digest" in error);
        toast.error(t(noAnswer ? "formSaveNoAnswer" : "formSaveFailed"));
      } finally {
        sending.current = false;
      }
    });
  }

  function onSubmit<T>(action: (formData: FormData) => Promise<T>, onDone?: (result: T) => void, message?: Saved) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const submitter = (event.nativeEvent as SubmitEvent).submitter ?? undefined;
      const formData = new FormData(event.currentTarget, submitter);
      if (once) {
        attempt.current = receiptAttempt(formData, attempt.current);
        formData.set("requestId", attempt.current.id);
      }
      const said = message ?? saved;
      run(() => action(formData), onDone, typeof said === "function" ? said(formData) : said);
    };
  }

  return { isPending, run, onSubmit };
}
