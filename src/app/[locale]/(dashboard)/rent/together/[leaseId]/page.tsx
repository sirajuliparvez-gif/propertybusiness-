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
import { formatTaka } from "@/lib/format";
import { getPersonLeases } from "@/lib/tenants-data";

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
  const [taxUnits, personLeases] = await Promise.all([getServiceTaxUnits(due.leaseIds, current), getPersonLeases(due.tenantId)]);
  // Money is taken one market at a time, so rent owed in another market gets a link to its own page.
  const elsewhere = new Map<string, { leaseId: string; name: string; due: number }>();
  for (const lease of personLeases) {
    if (lease.propertyId === due.propertyId || lease.due <= 0) continue;
    const market = elsewhere.get(lease.propertyId);
    elsewhere.set(lease.propertyId, { leaseId: market?.leaseId ?? lease.id, name: lease.propertyName, due: (market?.due ?? 0) + lease.due });
  }
  const linkQuery = new URLSearchParams({ ...(selected ? { month: selected } : {}), ...(embedded ? { embed: "1" } : {}) }).toString();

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
      {[...elsewhere.values()].map((market) => (
        <Link key={market.leaseId} href={`/rent/together/${market.leaseId}${linkQuery ? `?${linkQuery}` : ""}`}
          className="flex items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm hover:bg-warning/15">
          <span>{t("dueInOtherMarket", { name: market.name })}</span>
          <span className="shrink-0 font-semibold tabular-nums">{formatTaka(market.due)} →</span>
        </Link>
      ))}
      {/* Starts over when any balance changes, so nothing old stays typed. */}
      <TakeMoneyForm key={`money-${due.lines.map((line) => `${line.billId ?? line.leaseId}-${line.month}-${line.remainingCents}`).join()}`}
        leaseId={leaseId} month={selected} embedded={embedded} unprinted={unprinted === "1"} lines={due.lines} advance={due.advance} />
      <ServiceTaxControl key={`tax-${taxUnits.map((unit) => `${unit.rate?.kind}-${unit.rate?.value}-${unit.amount}`).join()}`} units={taxUnits} month={current} currentMonth={current} />
    </div>
  );
}
