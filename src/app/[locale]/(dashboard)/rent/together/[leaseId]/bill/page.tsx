import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { BillFormSession, BillMonthContent } from "@/components/properties/bill-form-session";
import { InvoiceMonthSelect } from "@/components/properties/invoice-month-select";
import { RentBillPrintForm } from "@/components/properties/rent-bill-print-form";
import { utilityBillEditors } from "@/components/properties/utility-bill-editors";
import { ServiceTaxControl } from "@/components/properties/service-tax-control";
import { getServiceTaxUnits } from "@/lib/service-tax-data";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireCurrentUser } from "@/lib/auth/session";
import { combineBillRows } from "@/lib/combined-bill";
import { joinUnits } from "@/lib/combined-rent";
import { dhakaISO, dhakaNow, dhakaTodayISO } from "@/lib/dhaka-time";
import { formatDate, formatTaka, monthLabel } from "@/lib/format";
import { isPaymentMonth, paymentMonthRange, previousPaymentMonth } from "@/lib/payment-month";
import { prisma } from "@/lib/prisma";
import { arrearsCandidates, rentBillPrintKeys, rentBillPrintRows, type RentBillPrintKey } from "@/lib/rent-bill-print";
import { formatRentBillNumber } from "@/lib/rent-bill-number";
import { isBillReady, startingChoice } from "@/lib/rent-bill-ready";
import { LEDGER_START_MONTH } from "@/lib/rent-ledger";
import { numericRentRates, rentTermsDueAmount, resolveRentTermsForMonth } from "@/lib/rent-terms";
import { getTenantProfile } from "@/lib/tenants-data";
import { sortByUnitLabel } from "@/lib/unit-label-key";

export default async function CombinedBillPage({ params, searchParams }: {
  params: Promise<{ leaseId: string }>;
  searchParams: Promise<{ month?: string; embed?: string }>;
}) {
  await requireCurrentUser();
  const { leaseId } = await params;
  const { month: requested, embed } = await searchParams;
  const embedded = embed === "1";
  const current = dhakaTodayISO().slice(0, 7);
  // Bills are only made for this month or an earlier one.
  const month = requested && isPaymentMonth(requested) && requested < current ? requested : current;

  const anchor = await prisma.tenantLease.findUnique({
    where: { id: leaseId }, select: { tenantId: true, unit: { select: { unitType: { select: { propertyId: true } } } } },
  });
  if (!anchor) notFound();
  const leases = await prisma.tenantLease.findMany({
    where: { tenantId: anchor.tenantId, status: "ACTIVE", unit: { unitType: { propertyId: anchor.unit.unitType.propertyId, property: { deletedAt: null } } } },
    select: {
      id: true, startDate: true, monthlyRentAmount: true, serviceChargeType: true, serviceChargeValue: true,
      rentRates: true, unit: { select: { label: true } },
    },
  });
  const shown = sortByUnitLabel(leases.filter((lease) => dhakaISO(lease.startDate).slice(0, 7) <= month), (lease) => lease.unit.label);
  if (!shown.length) notFound();

  const path = `/rent/together/${leaseId}/bill`;
  const returnTo = `${path}?month=${month}${embedded ? "&embed=1" : ""}`;
  const [units, t, nav, locale] = await Promise.all([
    Promise.all(shown.map(async (lease) => {
      const [tenant, print, number, ready] = await Promise.all([
        getTenantProfile(lease.id),
        prisma.rentBillPrint.findFirst({ where: { tenantLeaseId: lease.id, month }, orderBy: { revision: "desc" }, select: { revision: true, rows: true, printedAt: true } }),
        prisma.rentBillNumber.findUnique({
          where: { tenantLeaseId_month: { tenantLeaseId: lease.id, month } },
          select: { serial: true, property: { select: { billMarketCode: true } } },
        }),
        prisma.rentBillReady.findUnique({ where: { tenantLeaseId_month: { tenantLeaseId: lease.id, month } } }),
      ]);
      if (!tenant) notFound();
      const startMonth = dhakaISO(tenant.startDate).slice(0, 7);
      // Months before the app started tracking dues can be added to the bill by hand.
      const lastUntracked = previousPaymentMonth(LEDGER_START_MONTH);
      const recorded = new Set(tenant.payments.map((entry) => entry.month));
      const olderDueMonths = startMonth > lastUntracked ? [] : paymentMonthRange(startMonth, lastUntracked, 600).filter((item) => !recorded.has(item));
      const terms = {
        monthlyRentAmount: Number(lease.monthlyRentAmount), serviceChargeType: lease.serviceChargeType,
        serviceChargeValue: lease.serviceChargeValue == null ? null : Number(lease.serviceChargeValue),
      };
      const rates = numericRentRates(lease.rentRates);
      return {
        leaseId: lease.id,
        unit: lease.unit.label,
        revision: print?.revision ?? 0,
        billNumber: number ? formatRentBillNumber(number.property.billMarketCode, month, number.serial) : "",
        rows: rentBillPrintRows(tenant, month),
        arrears: arrearsCandidates(tenant, month),
        olderDueMonths,
        olderRentByMonth: Object.fromEntries(olderDueMonths.map((item) => [item, rentTermsDueAmount(resolveRentTermsForMonth(terms, rates, item))])),
        leaseStartMonth: startMonth,
        choice: startingChoice(ready, print),
        ready: ready && isBillReady(ready.preparedAt, print?.printedAt) ? { by: ready.preparedByName, at: ready.preparedAt } : null,
        editors: await utilityBillEditors(tenant, lease.id, month, returnTo),
        tenant: { name: tenant.tenantName, contact: tenant.contactInfo, property: tenant.propertyName },
      };
    })),
    getTranslations("Properties"),
    getTranslations("Nav"),
    getLocale(),
  ]);
  const [first] = units;
  const taxUnits = await getServiceTaxUnits(units.map((unit) => unit.leaseId), month);
  const unitText = joinUnits(units.map(({ unit }) => unit));
  const firstStart = units.map((unit) => unit.leaseStartMonth).sort()[0];
  // Under each charge, one block of entry fields per unit.
  const editors = Object.fromEntries(rentBillPrintKeys.filter((key) => key !== "RENT" && key !== "SERVICE_TAX").map((key) => [key, (
    <div key={key} className="mt-1 divide-y">
      {units.map((unit) => {
        const due = unit.rows.find((row) => row.key === key)?.dueCents;
        return (
          <details key={unit.leaseId}>
            <summary className="flex cursor-pointer items-center gap-2 py-1.5 text-sm">
              <span className="font-semibold">{t("unit")} {unit.unit}</span>
              <span className="ms-auto tabular-nums">{due == null ? t("billNoneYet") : formatTaka(due / 100, 2)}</span>
              <span className="text-primary underline-offset-2 hover:underline">{t(due == null ? "billAdd" : "billChange")}</span>
            </summary>
            <div className="pb-2">{unit.editors[key as RentBillPrintKey]}</div>
          </details>
        );
      })}
    </div>
  )]));

  return (
    <BillFormSession key={leaseId} month={month}>
      <div data-rent-bill-embed={embedded || undefined} data-tenant-invoice-page={embedded ? undefined : true} className="mx-auto w-full max-w-4xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 print:hidden">
          <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium">
            {embedded ? null : (
              <Button variant="outline" size="sm" render={<Link href={`/rent?month=${month}`} />} nativeButton={false}>{t("receiptBack")}</Button>
            )}
            {first.tenant.name}
            <span className="font-normal text-muted-foreground">{t("unit")} {unitText} · {monthLabel(month, locale)}</span>
          </span>
          <InvoiceMonthSelect leaseId={leaseId} months={[current]} selectedMonth={month} basePath={path} embedded
            minMonth={firstStart} maxMonth={current} />
        </div>
        <BillMonthContent>
          <RentBillPrintForm key={`${month}:${units.map((unit) => unit.ready?.at.getTime() ?? 0).join("-")}`}
            leaseId={first.leaseId} month={month} revision={0} printed={null} prepare embedded={embedded}
            returnTo={`/rent?month=${month}`} canAddDue
            rows={combineBillRows(units.map((unit) => ({ unit: unit.unit, rows: unit.rows })))}
            units={units.map(({ leaseId: id, unit, revision, billNumber, rows, arrears, olderDueMonths, olderRentByMonth, leaseStartMonth, choice }) =>
              ({ leaseId: id, unit, revision, billNumber, rows, arrears, olderDueMonths, olderRentByMonth, leaseStartMonth, choice }))}
            readyNote={units.every((unit) => unit.ready)
              ? t("rentBillReadyNote", { name: first.ready!.by ?? "—", date: formatDate(first.ready!.at, locale) }) : undefined}
            utilityEditors={editors}
            taxControl={<ServiceTaxControl key={taxUnits.map((unit) => `${unit.rate?.kind}-${unit.rate?.value}-${unit.amount}`).join()} units={taxUnits} month={month} currentMonth={current} />}
            header={{
              brand: nav("brand"),
              title: t("cashMemoRentTitle"),
              month: monthLabel(month, locale),
              property: first.tenant.property,
              unit: unitText,
              name: first.tenant.name,
              contact: first.tenant.contact,
              date: formatDate(dhakaNow(), locale),
              billNumber: first.billNumber,
              companyAddress: t("cashMemoCompanyAddress"),
              companyPhone: t("cashMemoCompanyPhone"),
              labels: {
                unit: t("cashMemoUnit"), name: t("cashMemoName"), month: t("invoiceBillMonth"),
                date: t("cashMemoDate"), billNumber: t("cashMemoBillNumber"),
              },
            }}
          />
        </BillMonthContent>
      </div>
    </BillFormSession>
  );
}
