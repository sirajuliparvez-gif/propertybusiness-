import { Fragment } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { formatDate, formatTaka, shortMonthLabel } from "@/lib/format";
import type { ShopReceipt } from "@/lib/rent-cash";
import { cn } from "@/lib/utils";

const cents = (values: number[]) => values.reduce((sum, value) => sum + Math.round(value * 100), 0) / 100;
const KEYS = ["current", "earlier", "advance", "bills", "total"] as const;

// Money that came in during a month, one row per shop, laid out like an accounts table: what was
// this month's rent, older dues (and which months), rent paid ahead, and bill money. Grouped by
// market with a subtotal under each, and the grand total ruled off at the end.
export async function ReceivedRentReport({ shops, title, number }: { shops: ShopReceipt[]; title: string; number?: number }) {
  const [t, locale] = await Promise.all([getTranslations("Properties"), getLocale()]);
  const heading = <h2 className="mb-2 break-after-avoid border-b-2 border-foreground pb-1 text-base font-bold">
    {number ? <span className="me-2 tabular-nums">{number}.</span> : null}{title}
  </h2>;
  if (shops.length === 0) {
    return <section className="break-inside-avoid">{heading}<p className="text-sm text-muted-foreground">{t("receivedRentEmpty")}</p></section>;
  }

  const sum = (list: ShopReceipt[]) => Object.fromEntries(KEYS.map((key) => [key, cents(list.map((shop) => shop[key]))])) as Record<(typeof KEYS)[number], number>;
  const groups = [...Map.groupBy(shops, (shop) => shop.propertyName)];
  // "অক্টো, নভে 2026": short months, the year written once per year.
  const months = (keys: string[]) => [...Map.groupBy(keys, (key) => key.slice(0, 4))]
    .map(([year, list]) => `${list.map((key) => shortMonthLabel(key, locale)).join(", ")} ${year}`).join("; ");
  const billNames: Record<string, string> = {
    ELECTRICITY: t("utilityTypeElectricity"), WATER: t("utilityTypeWater"), GAS: t("utilityTypeGas"),
    SERVICE_TAX: t("utilityTypeServiceTax"), SECURITY: t("utilityTypeSecurity"), WASTE: t("utilityTypeWaste"),
    OTHER: t("utilityTypeOther"),
  };

  const num = "whitespace-nowrap px-2 py-1.5 text-end align-top tabular-nums";
  const small = "block whitespace-normal text-xs font-normal text-muted-foreground";
  const cell = (amount: number, note?: string) => amount
    ? <>{formatTaka(amount)}{note ? <span className={small}>{note}</span> : null}</>
    : <span className="text-muted-foreground">—</span>;
  const totalCells = (totals: Record<(typeof KEYS)[number], number>) =>
    KEYS.map((key) => <td key={key} className={num}>{cell(totals[key])}</td>);

  return (
    <section>
      {heading}
      <div className="overflow-x-auto print:overflow-visible">
        <table className="w-full min-w-[42rem] text-xs print:min-w-0">
          <colgroup>
            <col />
            {KEYS.map((key) => <col key={key} className="w-[12.5%]" />)}
          </colgroup>
          <thead>
            <tr className="border-b border-foreground text-muted-foreground">
              <th scope="col" className="py-1.5 text-start font-semibold">{t("receivedRentShopTenant")}</th>
              <th scope="col" className="px-2 py-1.5 text-end font-semibold">{t("receivedRentCurrentShort")}</th>
              <th scope="col" className="px-2 py-1.5 text-end font-semibold">{t("receivedRentEarlierShort")}</th>
              <th scope="col" className="px-2 py-1.5 text-end font-semibold">{t("receivedRentAdvance")}</th>
              <th scope="col" className="px-2 py-1.5 text-end font-semibold">{t("receivedRentBillsShort")}</th>
              <th scope="col" className="px-2 py-1.5 text-end font-semibold">{t("receivedRentTotal")}</th>
            </tr>
          </thead>
          <tbody>
            {groups.map(([market, list]) => (
              <Fragment key={market}>
                <tr className="break-after-avoid">
                  <th scope="rowgroup" colSpan={6} className="pt-3 pb-1 text-start text-sm font-bold">{market}</th>
                </tr>
                {list.map((shop) => (
                  <tr key={shop.leaseId} className="border-b border-border/70">
                    <th scope="row" className="py-1.5 pe-2 ps-3 text-start align-top font-normal">
                      <span className="font-semibold">{shop.unitLabel}</span> · {shop.tenantName}
                      <span className={small}>{shop.days.map((day) => formatDate(day, locale)).join(", ")}</span>
                    </th>
                    <td className={num}>{cell(shop.current)}</td>
                    <td className={num}>{cell(shop.earlier, months(shop.earlierMonths))}</td>
                    <td className={num}>{cell(shop.advance, months(shop.advanceMonths))}</td>
                    <td className={num}>{cell(shop.bills, shop.billTypes.map((type) => billNames[type] ?? type).join(", "))}</td>
                    <td className={cn(num, "font-semibold")}>{cell(shop.total)}</td>
                  </tr>
                ))}
                {groups.length > 1 ? (
                  <tr className="border-b border-border font-semibold">
                    <th scope="row" className="py-1.5 ps-3 text-start">{t("marketSubtotal", { market })}</th>
                    {totalCells(sum(list))}
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-y-2 border-foreground text-sm font-bold">
              <th scope="row" className="py-2 text-start">{t("total")}</th>
              {totalCells(sum(shops))}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
