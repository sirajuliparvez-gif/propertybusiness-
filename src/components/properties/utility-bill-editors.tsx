import type { ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { EditUtilityBillDialog } from "@/components/properties/edit-utility-bill-dialog";
import { AddMeterBill, InvoiceUtilityFields } from "@/components/properties/invoice-utility-fields";
import { getPreviousTenantMeterReading } from "@/lib/actions/utility-bills";
import { dhakaISO, dhakaTodayISO } from "@/lib/dhaka-time";
import { formatDate } from "@/lib/format";
import { rentBillPrintKeys, type RentBillPrintKey } from "@/lib/rent-bill-print";
import type { TenantProfile } from "@/lib/tenants-data";

// The fields under each charge of the bill popup: type in a new bill (with meter readings),
// or correct one already saved. For one unit and one month.
export async function utilityBillEditors(tenant: TenantProfile, leaseId: string, month: string, returnTo: string) {
  const [t, locale] = await Promise.all([getTranslations("Properties"), getLocale()]);
  const leaseStartDay = dhakaISO(tenant.startDate);
  const leaseEnd = tenant.leaseStatus === "ACTIVE" ? null : (tenant.movedOutAt ?? tenant.endDate ?? null);
  const leaseEndDay = leaseEnd ? dhakaISO(leaseEnd) : null;
  const labels: Record<string, string> = {
    GAS: t("utilityTypeGas"), ELECTRICITY: t("utilityTypeElectricity"), WATER: t("utilityTypeWater"),
    WASTE: t("utilityTypeWaste"), SECURITY: t("utilityTypeSecurity"), SERVICE_TAX: t("utilityTypeServiceTax"), OTHER: t("utilityTypeOther"),
  };
  // Company-paid bills (water, by policy) are never charged to the tenant.
  const paidByCompany = (bill: { paidByCompany: boolean; type: string }) => bill.paidByCompany || bill.type === "WATER";
  const currentBills = tenant.utilityBills
    .filter((bill) => {
      const dueDay = dhakaISO(bill.dueDate);
      return bill.month === month && dueDay >= leaseStartDay && (!leaseEndDay || dueDay <= leaseEndDay);
    })
    .sort((a, b) => Number(paidByCompany(a)) - Number(paidByCompany(b)) || a.dueDate.getTime() - b.dueDate.getTime());
  const today = dhakaTodayISO();
  const defaultBillDate = month === today.slice(0, 7) ? today : `${month}-10`;
  const newBillDate = defaultBillDate < leaseStartDay ? leaseStartDay : defaultBillDate;
  const canAddBill = newBillDate.startsWith(month);
  const previousForNewBill = canAddBill && !currentBills.some(({ type }) => type === "ELECTRICITY")
    ? await getPreviousTenantMeterReading(leaseId, newBillDate) : null;

  return Object.fromEntries(
    rentBillPrintKeys.filter((type) => type !== "RENT" && type !== "SERVICE_TAX").map((type): [RentBillPrintKey, ReactNode] => {
      const bills = currentBills.filter((bill) => bill.type === type);
      const fixedAmount = tenant.utilityBillDefaults.find((item) => item.type === type)?.amount ?? null;
      const label = labels[type];
      const newBill = canAddBill && !bills.length ? <InvoiceUtilityFields key={`new-${type}`}
        leaseId={leaseId} month={month} dueDate={newBillDate} type={type as Exclude<RentBillPrintKey, "RENT">} label={label}
        fixedAmount={fixedAmount} previous={type === "ELECTRICITY" ? previousForNewBill?.reading : null} /> : null;
      // A shop with a second electricity meter gets its own, named bill alongside the first.
      const extraMeterBill = canAddBill && type === "ELECTRICITY" ? <AddMeterBill key={`extra-${bills.length}`}
        leaseId={leaseId} month={month} dueDate={newBillDate} label={label} fixedAmount={null} /> : null;
      if (!bills.length) return [type, <div key={type}>{newBill}{extraMeterBill}</div>];
      return [type, (
        <div key={type}>
          <ul className="divide-y">
            {bills.map((bill) => {
              const billKey = JSON.stringify([bill.type, bill.amount, bill.paidAmount, bill.dueDate, bill.paidByCompany,
                bill.meterReading, bill.previousMeterReadingOverride]);
              return (
                <li key={bill.id} className="py-1">
                  <InvoiceUtilityFields key={billKey + "-inline"} leaseId={leaseId} month={month}
                    dueDate={dhakaISO(bill.dueDate)} type={type as Exclude<RentBillPrintKey, "RENT">} label={label} fixedAmount={fixedAmount}
                    previous={bill.previousMeterReading} bill={bill}
                    dateLabel={formatDate(bill.dueDate, locale) + (paidByCompany(bill) ? ` · ${t("paidByCompanyBadge")}` : "")}
                    editAction={<EditUtilityBillDialog
                      key={bill.id}
                      bill={bill} returnTo={returnTo} fixedUnitId={bill.unitId}
                      invoice={{ leaseId, month, startDate: leaseStartDay }}
                    />} />
                </li>
              );
            })}
          </ul>
          {extraMeterBill}
        </div>
      )];
    }),
  ) as Partial<Record<RentBillPrintKey, ReactNode>>;
}
