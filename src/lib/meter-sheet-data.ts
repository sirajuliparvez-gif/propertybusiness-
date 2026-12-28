import { dhakaISO, dhakaTodayISO } from "@/lib/dhaka-time";
import { listMonthOptions, resolveListMonth } from "@/lib/list-month";
import { meterLines } from "@/lib/meter-sheet";
import { LEDGER_START_MONTH } from "@/lib/rent-ledger";
import { paymentMonthRange } from "@/lib/payment-month";
import { prisma } from "@/lib/prisma";
import { sortByUnitLabel } from "@/lib/unit-label-key";

// Every let shop with its electricity meters for one month, market by market.
export async function getMeterSheet(requestedMonth?: string) {
  const { selectedMonth, currentMonth } = resolveListMonth(requestedMonth);
  const month = selectedMonth ?? currentMonth;
  const [year, number] = month.split("-").map(Number);
  const monthEnd = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);

  const leases = await prisma.tenantLease.findMany({
    where: { status: "ACTIVE", unit: { unitType: { property: { deletedAt: null } } } },
    select: {
      id: true,
      startDate: true,
      tenant: { select: { name: true } },
      utilityBillDefaults: { where: { type: "ELECTRICITY" }, select: { amount: true, paidByCompany: true } },
      unit: {
        select: {
          id: true,
          label: true,
          unitType: { select: { property: { select: { id: true, name: true } } } },
          utilityBills: {
            where: { type: "ELECTRICITY" },
            select: {
              month: true, dueDate: true, createdAt: true, amount: true, meterReading: true,
              previousMeterReadingOverride: true, meterLabel: true, tenantLeaseId: true,
            },
          },
        },
      },
    },
  });

  const shops = leases.filter((lease) => dhakaISO(lease.startDate) <= monthEnd).map((lease) => {
    const bills = lease.unit.utilityBills.map((bill) => ({
      ...bill,
      amount: Number(bill.amount),
      meterReading: bill.meterReading == null ? null : Number(bill.meterReading),
      previousMeterReadingOverride: bill.previousMeterReadingOverride == null ? null : Number(bill.previousMeterReadingOverride),
    }));
    const fixed = lease.utilityBillDefaults[0];
    return {
      leaseId: lease.id,
      startDay: dhakaISO(lease.startDate),
      tenantName: lease.tenant.name,
      unitLabel: lease.unit.label,
      propertyId: lease.unit.unitType.property.id,
      propertyName: lease.unit.unitType.property.name,
      fixedAmount: fixed?.amount == null ? null : String(Number(fixed.amount)),
      paidByCompany: fixed?.paidByCompany ?? false,
      lines: meterLines(bills, month, lease.id, dhakaISO(lease.startDate)),
      bills,
    };
  });

  // The price of one unit as it came out on the newest bill, offered as a starting point.
  const lastPriced = shops.filter((shop) => shop.fixedAmount == null).flatMap((shop) => shop.bills)
    .filter((bill) => bill.meterReading != null && bill.previousMeterReadingOverride != null && bill.meterReading > bill.previousMeterReadingOverride)
    .sort((a, b) => b.dueDate.getTime() - a.dueDate.getTime() || b.createdAt.getTime() - a.createdAt.getTime())[0];
  const lastRate = lastPriced ? Math.round(lastPriced.amount / (lastPriced.meterReading! - lastPriced.previousMeterReadingOverride!) * 100) / 100 : null;

  const markets = [...new Map(shops.map((shop) => [shop.propertyId, shop.propertyName]))]
    .map(([id, name]) => ({
      id,
      name,
      shops: sortByUnitLabel(shops.filter((shop) => shop.propertyId === id), (shop) => shop.unitLabel)
        .map((shop) => ({
          leaseId: shop.leaseId, startDay: shop.startDay, tenantName: shop.tenantName, unitLabel: shop.unitLabel,
          fixedAmount: shop.fixedAmount, paidByCompany: shop.paidByCompany, lines: shop.lines,
        })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "bn"));

  const today = dhakaTodayISO();
  return {
    month,
    currentMonth,
    monthStart: `${month}-01`,
    monthEnd,
    billDate: today.slice(0, 7) === month ? today : monthEnd,
    lastRate,
    markets,
    availableMonths: listMonthOptions(currentMonth >= LEDGER_START_MONTH ? paymentMonthRange(LEDGER_START_MONTH, currentMonth, 600) : [], currentMonth, month),
  };
}

export type MeterSheetData = Awaited<ReturnType<typeof getMeterSheet>>;
