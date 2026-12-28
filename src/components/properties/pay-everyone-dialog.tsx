"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Users } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/properties/form-field";
import { PaymentMethodPicker } from "@/components/properties/payment-method-picker";
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { payManySalaries } from "@/lib/actions/payroll";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { formatTaka, monthLabel } from "@/lib/format";

type Person = { id: string; name: string; role: string; propertyName: string | null; status: string; owedMonths: { month: string; gap: number }[] };

// One month's salary for everyone at once: untick whoever is not paid now, press once.
export function PayEveryoneDialog({ staff, selectedMonth }: { staff: Person[]; selectedMonth?: string }) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const router = useRouter();
  const { isPending, run } = useSafeSubmit();
  const [open, setOpen] = useState(false);
  const [pickedMonth, setPickedMonth] = useState(selectedMonth ?? "");
  const [left, setLeft] = useState<string[]>([]);
  const [method, setMethod] = useState("CASH");
  const [date, setDate] = useState(dhakaTodayISO);

  // Someone switched off is not paid until switched on again.
  const payable = staff.filter((person) => person.status !== "INACTIVE");
  const months = [...new Set(payable.flatMap((person) => person.owedMonths.map((entry) => entry.month)))].sort().reverse();
  const month = months.includes(pickedMonth) ? pickedMonth : months[0];
  const people = payable.flatMap((person) => {
    const owed = person.owedMonths.find((entry) => entry.month === month);
    return owed && owed.gap > 0 ? [{ ...person, owed: owed.gap }] : [];
  });
  const chosen = people.filter((person) => !left.includes(person.id));
  const total = chosen.reduce((sum, person) => sum + person.owed, 0);
  const today = dhakaTodayISO();

  if (!month) return null;

  function pay() {
    run(() => payManySalaries({ month, date, method, people: chosen.map((person) => ({ id: person.id, owed: person.owed })) }), (result) => {
      if (result.paid) toast.success(t("payAllDone", { count: result.paid, amount: formatTaka(result.total) }));
      if (result.failed.length) {
        toast.error(t("payAllFailed", { names: people.filter((person) => result.failed.includes(person.id)).map((person) => person.name).join(", ") }));
      }
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) { setLeft([]); setPickedMonth(selectedMonth ?? ""); setDate(dhakaTodayISO()); } }}>
      <DialogTrigger render={<Button type="button" size="sm" />}>
        <Users className="size-4" />{t("payAllButton")}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{t("payAllTitle")}</DialogTitle></DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); pay(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={t("payAllMonth")} htmlFor="pay-all-month">
              <select id="pay-all-month" value={month} onChange={(event) => { setPickedMonth(event.target.value); setLeft([]); }}
                className="h-9 w-full rounded-lg border bg-background px-2 text-sm">
                {months.map((value) => <option key={value} value={value}>{monthLabel(value, locale)}</option>)}
              </select>
            </FormField>
            <FormField label={t("payAllDate")} htmlFor="pay-all-date" required>
              <Input id="pay-all-date" type="date" required max={today} value={date} onChange={(event) => setDate(event.target.value)} />
            </FormField>
          </div>

          <div>
            <label className="flex min-h-10 cursor-pointer items-center gap-3 px-3 text-sm font-medium">
              <Checkbox checked={chosen.length === people.length} indeterminate={chosen.length > 0 && chosen.length < people.length}
                onCheckedChange={(on) => setLeft(on ? [] : people.map((person) => person.id))} />
              {t("payAllEveryone", { count: people.length })}
            </label>
            <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">
              {people.map((person) => (
                <li key={person.id}>
                  <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2">
                    <Checkbox checked={!left.includes(person.id)}
                      onCheckedChange={(on) => setLeft((all) => (on ? all.filter((id) => id !== person.id) : [...all, person.id]))} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{person.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{person.role} · {person.propertyName ?? t("companyStaffLabel")}</span>
                    </span>
                    <span className="font-mono text-sm font-semibold tabular-nums">{formatTaka(person.owed)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>

          <PaymentMethodPicker value={method} onChange={setMethod} />
          <p className="flex items-baseline justify-between rounded-lg bg-muted px-3 py-2 text-sm font-medium">
            {t("payAllTotal", { count: chosen.length })}
            <span className="font-mono text-lg font-bold tabular-nums">{formatTaka(total)}</span>
          </p>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>{t("cancel")}</DialogClose>
            <Button type="submit" disabled={isPending || !chosen.length}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t("payAllSubmit", { count: chosen.length })}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
