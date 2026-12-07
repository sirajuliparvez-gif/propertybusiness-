import { combineBillRows } from "@/lib/combined-bill";
import { joinUnits } from "@/lib/combined-rent";
import { dhakaISO, dhakaTodayISO } from "@/lib/dhaka-time";
import { prisma } from "@/lib/prisma";
import { rentBillPrintRows, type RentBillPrintRow, type RentBillPrintRowKey } from "@/lib/rent-bill-print";
import { formatRentBillNumber } from "@/lib/rent-bill-number";
import { groupReadyBills, isBillReady, readBillChoice, readyBillRows } from "@/lib/rent-bill-ready";
import { getTenantProfile } from "@/lib/tenants-data";
import { sortByUnitLabel } from "@/lib/unit-label-key";

// One shop's part of a bill, with what the print record needs to check it later.
export type ReadyBillUnit = {
  leaseId: string;
  unit: string;
  revision: number;
  billNumber: string;
  keys: RentBillPrintRowKey[];
  arrearsIds: string[];
  // The rows exactly as they print, as JSON: saved as printed only if they still come out the same.
  preview: string;
};

export type ReadyBill = {
  key: string;
  // The month the bill is for.
  month: string;
  propertyId: string;
  propertyName: string;
  tenantName: string;
  contact: string | null;
  unitText: string;
  preparedBy: string | null;
  units: ReadyBillUnit[];
  // What prints on the paper: the shops' rows added up when there are several.
  rows: RentBillPrintRow[];
  correction: number;
  totalCents: number;
};

// Runs `work` over `items` a few at a time, keeping the order.
async function inBatches<T, R>(items: T[], size: number, work: (item: T) => Promise<R>) {
  const results: R[] = [];
  for (let index = 0; index < items.length; index += size) {
    results.push(...await Promise.all(items.slice(index, index + size).map(work)));
  }
  return results;
}

export type PartialBill = { month: string; tenantName: string; propertyName: string; unitText: string };

// Every bill that someone has prepared and nobody has printed yet, whatever month it is for:
// month by month, then market by market. A shop can have more than one month waiting.
export async function getReadyBills() {
  const groups = await findReadyGroups();
  if (!groups) return { bills: [] as ReadyBill[], partial: [] as PartialBill[] };
  const { complete, partial, readyBy, latestPrint, numberBy } = groups;

  const built = await inBatches(complete, 6, async (group: ReadyShop[]): Promise<ReadyBill | ReadyShop[]> => {
    const sorted = sortByUnitLabel(group, (shop) => shop.unit);
    const { month } = sorted[0];
    const units = await Promise.all(sorted.map(async (shop) => {
      const ready = readyBy.get(shop.key)!;
      const choice = readBillChoice(ready.selected, ready.arrearsIds);
      const tenant = choice ? await getTenantProfile(shop.leaseId) : null;
      if (!choice || !tenant) return null;
      const draft = readyBillRows(rentBillPrintRows(tenant, month, choice.arrearsIds), choice);
      return {
        tenant, draft,
        unit: {
          leaseId: shop.leaseId, unit: shop.unit, revision: latestPrint.get(shop.key)?.revision ?? 0,
          billNumber: numberBy.get(shop.key) ?? "", keys: draft.map(({ key }) => key),
          arrearsIds: choice.arrearsIds, preview: JSON.stringify(draft),
        } satisfies ReadyBillUnit,
      };
    }));
    // A saved choice that no longer makes a bill: left for someone to open and look at.
    if (units.some((unit) => !unit || !unit.draft.length)) return group;
    const parts = units.map((unit) => unit!);
    const [first] = parts;
    const rows = parts.length > 1 ? combineBillRows(parts.map((part) => ({ unit: part.unit.unit, rows: part.draft }))) : first.draft;
    return {
      key: `${first.unit.leaseId}|${month}`,
      month,
      propertyId: sorted[0].propertyId,
      propertyName: first.tenant.propertyName,
      tenantName: first.tenant.tenantName,
      contact: first.tenant.contactInfo,
      unitText: joinUnits(parts.map((part) => part.unit.unit)),
      preparedBy: readyBy.get(sorted[0].key)?.preparedByName ?? null,
      units: parts.map((part) => part.unit),
      rows,
      // A one-shop bill printed before shows which correction this is, as on its own bill page.
      correction: parts.length === 1 ? first.unit.revision : 0,
      totalCents: rows.reduce((sum, row) => sum + row.remainingCents, 0),
    };
  });

  const bills = built.filter((bill): bill is ReadyBill => !Array.isArray(bill));
  const unbuilt = built.filter((bill) => Array.isArray(bill));
  // Oldest month first; in a month, market by market, shops in their usual order.
  const ordered = [...Map.groupBy(bills, (bill) => bill.month)].sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([, ofMonth]) => [...Map.groupBy(ofMonth, (bill) => bill.propertyName)].sort(([a], [b]) => a.localeCompare(b, "bn"))
      .flatMap(([, list]) => sortByUnitLabel(list, (bill) => bill.units[0].unit)));
  return {
    bills: ordered,
    // Shared bills with a shop not yet saved, and bills that could not be built: opened one by one.
    partial: [...partial, ...unbuilt].map((group): PartialBill => ({
      month: group[0].month, tenantName: group[0].tenantName, propertyName: group[0].propertyName,
      unitText: joinUnits(sortByUnitLabel(group, (shop) => shop.unit).map((shop) => shop.unit)),
    })).sort((a, b) => a.month.localeCompare(b.month)),
  };
}

// How many bills are waiting to be printed, in every month, for the rent page's button.
export async function countReadyBills() {
  return (await findReadyGroups())?.complete.length ?? 0;
}

type ReadyShop = {
  key: string; leaseId: string; month: string; tenantId: string; propertyId: string;
  propertyName: string; tenantName: string; unit: string; ready: boolean;
};

// The saved, unprinted bills grouped the way they print: a tenant's shops of one market and month
// share a bill. Only a few small queries: building the bills themselves is the costly part.
async function findReadyGroups() {
  const current = dhakaTodayISO().slice(0, 7);
  const leaseWhere = { status: "ACTIVE" as const, unit: { unitType: { property: { deletedAt: null } } } };
  const readied = await prisma.rentBillReady.findMany({
    where: { month: { lte: current }, tenantLease: leaseWhere },
    select: { month: true, tenantLease: { select: { tenantId: true, unit: { select: { unitType: { select: { propertyId: true } } } } } } },
  });
  if (!readied.length) return null;

  // Every shop of those tenants in those markets: a shared bill needs all of them.
  const pairs = [...new Map(readied.map(({ tenantLease: lease }) =>
    [`${lease.tenantId}|${lease.unit.unitType.propertyId}`, { tenantId: lease.tenantId, propertyId: lease.unit.unitType.propertyId }])).values()];
  const months = [...new Set(readied.map((item) => item.month))];
  const wanted = new Set(readied.map(({ month, tenantLease: lease }) => `${lease.tenantId}|${lease.unit.unitType.propertyId}|${month}`));
  const leases = await prisma.tenantLease.findMany({
    where: {
      status: "ACTIVE",
      OR: pairs.map(({ tenantId, propertyId }) => ({ tenantId, unit: { unitType: { propertyId, property: { deletedAt: null } } } })),
    },
    select: {
      id: true, tenantId: true, startDate: true, tenant: { select: { name: true } },
      unit: { select: { label: true, unitType: { select: { propertyId: true, property: { select: { name: true } } } } } },
    },
  });
  const ids = leases.map((lease) => lease.id);
  const where = { month: { in: months }, tenantLeaseId: { in: ids } };
  const [readies, prints, numbers] = await Promise.all([
    prisma.rentBillReady.findMany({ where }),
    prisma.rentBillPrint.findMany({ where, orderBy: { revision: "desc" }, select: { tenantLeaseId: true, month: true, revision: true, printedAt: true } }),
    prisma.rentBillNumber.findMany({ where, select: { tenantLeaseId: true, month: true, serial: true, property: { select: { billMarketCode: true } } } }),
  ]);
  const keyOf = (item: { tenantLeaseId: string; month: string }) => `${item.tenantLeaseId}|${item.month}`;
  const readyBy = new Map(readies.map((item) => [keyOf(item), item]));
  const latestPrint = new Map<string, (typeof prints)[number]>();
  for (const print of prints) if (!latestPrint.has(keyOf(print))) latestPrint.set(keyOf(print), print);
  const numberBy = new Map(numbers.map((item) => [keyOf(item), formatRentBillNumber(item.property.billMarketCode, item.month, item.serial)]));

  // One entry per shop and month that has a saved bill somewhere in its tenant's market.
  const shops = months.flatMap((month) => leases.flatMap((lease): ReadyShop[] => {
    const propertyId = lease.unit.unitType.propertyId;
    if (!wanted.has(`${lease.tenantId}|${propertyId}|${month}`) || dhakaISO(lease.startDate).slice(0, 7) > month) return [];
    const key = `${lease.id}|${month}`;
    return [{
      key, leaseId: lease.id, month, tenantId: lease.tenantId, propertyId,
      propertyName: lease.unit.unitType.property.name, tenantName: lease.tenant.name, unit: lease.unit.label,
      ready: isBillReady(readyBy.get(key)?.preparedAt, latestPrint.get(key)?.printedAt),
    }];
  }));
  return { ...groupReadyBills(shops), readyBy, latestPrint, numberBy };
}
