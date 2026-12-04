import { dhakaISO } from "@/lib/dhaka-time";
import { prisma } from "@/lib/prisma";
import { numericRentRates, resolveRentTermsForMonth } from "@/lib/rent-terms";
import { sortByUnitLabel } from "@/lib/unit-label-key";
import { storedServiceTaxRate, type ServiceTaxRate } from "@/lib/service-tax";

export type ServiceTaxUnit = {
  leaseId: string; unit: string;
  // The rent a percentage is worked out from, and the first day a charge bill may be dated.
  rent: number; dueDate: string;
  rate: ServiceTaxRate | null;
  // This month's charge bill, if there is one.
  amount: number | null; paid: boolean; billId: string | null;
};

export async function getServiceTaxUnits(leaseIds: string[], month: string): Promise<ServiceTaxUnit[]> {
  const leases = await prisma.tenantLease.findMany({
    where: { id: { in: leaseIds }, status: "ACTIVE" },
    include: {
      rentRates: true,
      unit: { select: { label: true } },
      utilityBills: { where: { type: "SERVICE_TAX", month }, select: { id: true, amount: true, paidAmount: true } },
    },
  });
  return sortByUnitLabel(leases, (lease) => lease.unit.label).flatMap((lease) => {
    const start = dhakaISO(lease.startDate);
    if (start.slice(0, 7) > month) return [];
    const terms = resolveRentTermsForMonth({
      monthlyRentAmount: Number(lease.monthlyRentAmount), serviceChargeType: lease.serviceChargeType,
      serviceChargeValue: lease.serviceChargeValue == null ? null : Number(lease.serviceChargeValue),
    }, numericRentRates(lease.rentRates), month);
    const bill = lease.utilityBills[0];
    return [{
      leaseId: lease.id,
      unit: lease.unit.label,
      rent: terms.monthlyRentAmount,
      dueDate: start > `${month}-10` ? start : `${month}-10`,
      rate: storedServiceTaxRate(lease),
      amount: bill ? Number(bill.amount) : null,
      paid: bill ? Number(bill.paidAmount) > 0 : false,
      billId: bill?.id ?? null,
    }];
  });
}
