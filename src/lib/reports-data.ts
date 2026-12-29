import { dhakaNow } from "@/lib/dhaka-time";
import { prisma } from "@/lib/prisma";
import { isIncome } from "@/lib/finance-types";
import { reportingMonthKey } from "@/lib/reporting-period";
import { resolveListMonth } from "@/lib/list-month";

function monthKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// Same classification as transactions-data.ts, split one level further here —
// owner rent and payroll each get their own waterfall line (mirroring how
// prominently this app already treats them elsewhere), and utility now gets
// its own line too — a company-absorbed utility bill (see payUtilityBill's
// company-covers-the-shortfall branch) is a real, visible cost, not a
// generic "other" one, so a manager can actually see how much unpaid/skipped
// utility bills have cost them instead of it hiding inside "অন্যান্য".
// Maintenance/other stay merged into that leftover bucket, matching
// properties-data.ts's own NON_CORE_EXPENSE_TYPES grouping. Guest-stay
// revenue and service charge both count as income alongside tenant rent —
// all real operating revenue. UTILITY_PROFIT_FROM_TENANT (tenant paid more
// than the actual bill) is real income too, unlike the plain reimbursement
// case which stays excluded as a pass-through.
const OWNER_RENT_TYPE = "RENT_PAID_TO_OWNER";
const PAYROLL_TYPE = "PAYROLL_EXPENSE";
const UTILITY_EXPENSE_TYPE = "UTILITY_EXPENSE";
const OTHER_EXPENSE_TYPES = ["UTILITY_EXPENSE", "MAINTENANCE_EXPENSE", "OTHER"] as const;

const MONTHS_BACK = 6;
// Sentinel key for transactions with no propertyId (company-level staff
// payroll — see Employee.propertyId) — grouped as their own synthetic "row"
// in the per-property breakdown instead of silently vanishing.
// NOT exported: this module pulls in the Prisma client, which can't be
// imported into "use client" components — reports-view.tsx keeps its own
// copy of this exact literal instead of sharing an import across that boundary.
const COMPANY_KEY = "__company__";

type Bucket = {
  income: number;
  ownerRent: number;
  payroll: number;
  utility: number;
  maintenance: number;
  other: number;
};

function emptyBucket(): Bucket {
  return { income: 0, ownerRent: 0, payroll: 0, utility: 0, maintenance: 0, other: 0 };
}

function deriveMonth(b: Bucket) {
  const otherExpense = b.utility + b.maintenance + b.other;
  const grossProfit = b.income - b.ownerRent;
  const netProfit = grossProfit - b.payroll - otherExpense;
  const margin = b.income > 0 ? Math.round((netProfit / b.income) * 1000) / 10 : 0;
  return { ...b, otherExpense, grossProfit, netProfit, margin };
}

export async function getReportsData() {
  const now = dhakaNow();
  // The window's edges are Bangladesh midnights; the server's own clock (UTC) would drop the
  // first six hours of the oldest month.
  const rangeStart = resolveListMonth(monthKey(new Date(now.getFullYear(), now.getMonth() - (MONTHS_BACK - 1), 1)), now).start;
  const rangeEnd = resolveListMonth(undefined, now).end;

  const [transactions, properties] = await Promise.all([
    prisma.transaction.findMany({
      where: { date: { gte: rangeStart, lt: rangeEnd } },
      select: {
        type: true,
        amount: true,
        date: true,
        propertyId: true,
        utilityBill: { select: { type: true } },
        property: { select: { name: true, type: true } },
      },
    }),
    prisma.property.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, type: true, deletedAt: true },
    }),
  ]);

  // Fixed 6-month key sequence (oldest → newest) so a month with zero
  // transactions still shows as a real zero bar, not a gap.
  const monthKeys = Array.from({ length: MONTHS_BACK }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (MONTHS_BACK - 1 - i), 1);
    return { key: monthKey(d), date: d };
  });

  const byMonth = new Map<string, Bucket>(monthKeys.map((m) => [m.key, emptyBucket()]));
  // propertyId -> monthKey -> Bucket
  const byPropertyMonth = new Map<string, Map<string, Bucket>>();

  for (const t of transactions) {
    const key = reportingMonthKey(t.date);
    const bucket = byMonth.get(key);
    if (!bucket) continue; // outside the 6-month window (shouldn't happen given the query filter)
    const amount = Number(t.amount);

    if (isIncome(t.type, t.utilityBill?.type)) bucket.income += amount;
    else if (t.type === OWNER_RENT_TYPE) bucket.ownerRent += amount;
    else if (t.type === PAYROLL_TYPE) bucket.payroll += amount;
    else if ((OTHER_EXPENSE_TYPES as readonly string[]).includes(t.type)) {
      if (t.type === UTILITY_EXPENSE_TYPE) bucket.utility += amount;
      else if (t.type === "MAINTENANCE_EXPENSE") bucket.maintenance += amount;
      else bucket.other += amount;
    } else {
      continue; // pass-through types (downpayment/utility reimbursement) never enter the P&L
    }

    const propertyKey = t.propertyId ?? COMPANY_KEY;
    if (!byPropertyMonth.has(propertyKey)) byPropertyMonth.set(propertyKey, new Map());
    const perProperty = byPropertyMonth.get(propertyKey)!;
    if (!perProperty.has(key)) perProperty.set(key, emptyBucket());
    const pBucket = perProperty.get(key)!;
    if (isIncome(t.type, t.utilityBill?.type)) pBucket.income += amount;
    else if (t.type === OWNER_RENT_TYPE) pBucket.ownerRent += amount;
    else if (t.type === PAYROLL_TYPE) pBucket.payroll += amount;
    else if (t.type === UTILITY_EXPENSE_TYPE) pBucket.utility += amount;
    else if (t.type === "MAINTENANCE_EXPENSE") pBucket.maintenance += amount;
    else if ((OTHER_EXPENSE_TYPES as readonly string[]).includes(t.type)) pBucket.other += amount;
  }

  const months = monthKeys.map(({ key, date }) => ({
    month: key,
    date,
    ...deriveMonth(byMonth.get(key)!),
  }));

  // Per-property P&L, one full breakdown per month key, so the client can
  // switch the selected period without another round-trip.
  const propertyPLByMonth = new Map<string, ReturnType<typeof buildPropertyRows>>();
  function buildPropertyRows(key: string) {
    // A market taken off the list still shows in the months it had money, or the rows would not add
    // up to the month's total.
    const rows = properties.filter((p) => !p.deletedAt || byPropertyMonth.get(p.id)?.has(key)).map((p) => {
      const bucket = byPropertyMonth.get(p.id)?.get(key) ?? emptyBucket();
      return { propertyId: p.id, propertyName: p.name, propertyType: p.type, ...deriveMonth(bucket) };
    });
    // Company-level staff (no property) get their own synthetic row instead
    // of silently vanishing from the breakdown — only shown for a month that
    // actually has one, not padded in as an always-present zero row.
    const companyBucket = byPropertyMonth.get(COMPANY_KEY)?.get(key);
    if (companyBucket) {
      rows.push({
        propertyId: COMPANY_KEY,
        // Client renders a translated label for this row keyed off propertyId
        // === COMPANY_KEY instead of this raw name — kept human-readable here
        // only as a safety fallback, never actually displayed as-is.
        propertyName: "Company staff / admin expense",
        propertyType: null,
        ...deriveMonth(companyBucket),
      });
    }
    return rows.sort((a, b) => b.netProfit - a.netProfit);
  }
  for (const { key } of monthKeys) propertyPLByMonth.set(key, buildPropertyRows(key));

  return {
    months,
    propertyPLByMonth: Object.fromEntries(propertyPLByMonth),
    defaultMonth: monthKeys[monthKeys.length - 1].key,
  };
}

export type ReportsData = Awaited<ReturnType<typeof getReportsData>>;
