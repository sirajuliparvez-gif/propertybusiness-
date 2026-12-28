import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { TakeMoneyForm } from "@/components/properties/take-money-form";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireCurrentUser } from "@/lib/auth/session";
import { getCombinedRentDue } from "@/lib/combined-rent-data";
import { ServiceTaxControl } from "@/components/properties/service-tax-control";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { getServiceTaxUnits } from "@/lib/service-tax-data";
import { isPaymentMonth } from "@/lib/payment-month";

export default async function CombinedRentPage({ params, searchParams }: {
  params: Promise<{ leaseId: string }>;
  searchParams: Promise<{ month?: string; embed?: string; unprinted?: string }>;
}) {
  await requireCurrentUser();
  const { leaseId } = await params;
  const { month, embed, unprinted } = await searchParams;
  // Opened in the rent list's popup, like the one-unit collection.
  const embedded = embed === "1";
  const due = await getCombinedRentDue(leaseId, month);
  if (!due) notFound();
  const t = await getTranslations("Properties");
  const selected = month && isPaymentMonth(month) ? month : "";
  const current = dhakaTodayISO().slice(0, 7);
  const taxUnits = await getServiceTaxUnits(due.leaseIds, current);

  return (
    <div data-rent-bill-embed={embedded || undefined} className="mx-auto flex w-full max-w-xl flex-col gap-3">
      {embedded ? null : (
        <Button variant="outline" size="sm" className="self-start" render={<Link href={selected ? `/rent?month=${selected}` : "/rent"} />} nativeButton={false}>
          {t("receiptBack")}
        </Button>
      )}
      <div className="rounded-lg bg-muted/60 px-3 py-2">
        <h1 className="text-base font-semibold">{due.tenantName}</h1>
        <p className="text-sm">{t("cashMemoUnit")}: {due.units}</p>
        <p className="text-xs text-muted-foreground">{due.propertyName}</p>
      </div>
      {/* Starts over when any balance changes, so nothing old stays typed. */}
      <TakeMoneyForm key={due.lines.map((line) => `${line.billId ?? line.leaseId}-${line.month}-${line.remainingCents}`).join()}
        leaseId={leaseId} month={selected} embedded={embedded} unprinted={unprinted === "1"} lines={due.lines} advance={due.advance} />
      <ServiceTaxControl key={taxUnits.map((unit) => `${unit.rate?.kind}-${unit.rate?.value}-${unit.amount}`).join()} units={taxUnits} month={current} currentMonth={current} />
    </div>
  );
}
