import { getLocale, getTranslations } from "next-intl/server";
import { ReadyBillsPrint } from "@/components/properties/ready-bills-print";
import { requireCurrentUser } from "@/lib/auth/session";
import { dhakaNow } from "@/lib/dhaka-time";
import { formatDate, monthLabel } from "@/lib/format";
import { getReadyBills } from "@/lib/ready-bills-data";

// Every prepared bill, of any month, on one page, to print them all at once.
export default async function ReadyBillsPage({ searchParams }: {
  searchParams: Promise<{ month?: string; market?: string }>;
}) {
  await requireCurrentUser();
  const { month: requestedMonth, market } = await searchParams;
  const [{ bills, partial }, t, nav, locale] = await Promise.all([
    getReadyBills(), getTranslations("Properties"), getTranslations("Nav"), getLocale(),
  ]);
  // The months that have bills waiting, each with how many.
  const months = [...Map.groupBy(bills, (bill) => bill.month)].map(([month, list]) => ({ month, name: monthLabel(month, locale), count: list.length }));
  const month = months.some((item) => item.month === requestedMonth) ? requestedMonth! : "";
  const ofMonth = month ? bills.filter((bill) => bill.month === month) : bills;
  const markets = [...new Map(ofMonth.map((bill) => [bill.propertyId, bill.propertyName]))].map(([id, name]) => ({ id, name }));
  const marketId = markets.some((item) => item.id === market) ? market! : "";
  const marketName = markets.find((item) => item.id === marketId)?.name;
  const shown = marketId ? ofMonth.filter((bill) => bill.propertyId === marketId) : ofMonth;

  return (
    <ReadyBillsPrint
      key={`${month}:${marketId}`}
      months={months}
      month={month}
      markets={markets}
      marketId={marketId}
      bills={shown.map((bill) => ({ ...bill, monthName: monthLabel(bill.month, locale) }))}
      partial={partial
        .filter((item) => (!month || item.month === month) && (!marketName || item.propertyName === marketName))
        .map((item) => ({ ...item, monthName: monthLabel(item.month, locale) }))}
      header={{
        brand: nav("brand"),
        title: t("cashMemoRentTitle"),
        date: formatDate(dhakaNow(), locale),
        companyAddress: t("cashMemoCompanyAddress"),
        companyPhone: t("cashMemoCompanyPhone"),
        labels: {
          unit: t("cashMemoUnit"), name: t("cashMemoName"), month: t("invoiceBillMonth"),
          date: t("cashMemoDate"), billNumber: t("cashMemoBillNumber"),
        },
      }}
    />
  );
}
