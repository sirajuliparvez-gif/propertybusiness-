"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AddGuestStayDialogGlobal } from "@/components/properties/add-guest-stay-dialog-global";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { formatDate } from "@/lib/format";
import type { AllGuestStaysData } from "@/lib/guest-stays-data";
import { findClash, nextDay, type RoomStay } from "@/lib/room-booking";
import { cn } from "@/lib/utils";

const DAYS = 14;

// Every room against two weeks of nights: who is where, and which nights are free to book.
export function RoomCalendar({ properties, stays }: { properties: AllGuestStaysData["propertiesWithUnits"]; stays: RoomStay[] }) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const today = dhakaTodayISO();
  const [start, setStart] = useState(today);
  const [pick, setPick] = useState<{ propertyId: string; unitId: string; date: string } | null>(null);
  const days = Array.from({ length: DAYS }, (_, index) => nextDay(start, index));
  const intl = locale === "bn" ? "bn-BD-u-nu-latn" : "en-US";
  const part = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T00:00:00Z`).toLocaleDateString(intl, { ...options, timeZone: "UTC" });

  // One row as runs of nights: each free night on its own, each booking as one bar.
  const runs = (unitId: string) => {
    const cells: { day: string; nights: number; stay: RoomStay | null }[] = [];
    for (const day of days) {
      const stay = findClash(stays, unitId, day, null, today);
      const last = cells.at(-1);
      if (stay && last?.stay === stay) last.nights += 1;
      else cells.push({ day, nights: 1, stay });
    }
    return cells;
  };

  return (
    <section aria-labelledby="room-calendar" className="rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="room-calendar" className="text-base font-semibold">{t("roomCalendar")}</h2>
          <p className="text-xs text-muted-foreground">{t("roomCalendarHint")}</p>
        </div>
        <div className="flex items-center gap-1">
          <Button type="button" size="icon-sm" variant="outline" aria-label={t("roomCalendarPrev")} onClick={() => setStart(nextDay(start, -DAYS))}><ChevronLeft className="size-4" /></Button>
          <Button type="button" size="sm" variant="outline" disabled={start === today} onClick={() => setStart(today)}>{t("roomCalendarToday")}</Button>
          <Button type="button" size="icon-sm" variant="outline" aria-label={t("roomCalendarNext")} onClick={() => setStart(nextDay(start, DAYS))}><ChevronRight className="size-4" /></Button>
        </div>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[52rem] table-fixed border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 w-24 bg-card p-1.5 text-left font-medium text-muted-foreground">{t("roomCalendarRoom")}</th>
              {days.map((day, index) => (
                <th key={day} scope="col" aria-current={day === today ? "date" : undefined}
                  className={cn("p-1 text-center font-medium", day === today ? "rounded-t-md bg-primary/10 text-primary" : "text-muted-foreground")}>
                  <span className="block">{part(day, { weekday: "short" })}</span>
                  <span className="block text-sm font-semibold tabular-nums">{part(day, { day: "numeric" })}</span>
                  <span className="block h-4">{index === 0 || day.endsWith("-01") ? part(day, { month: "short" }) : null}</span>
                </th>
              ))}
            </tr>
          </thead>
          {properties.map((property) => (
            <tbody key={property.id}>
              {properties.length > 1 ? (
                <tr><th scope="colgroup" colSpan={DAYS + 1} className="border-t p-1.5 text-left font-semibold">{property.name}</th></tr>
              ) : null}
              {property.units.map((unit) => (
                <tr key={unit.id}>
                  <th scope="row" className="sticky left-0 z-10 truncate border-t bg-card p-1.5 text-left font-mono text-sm font-medium">{unit.label}</th>
                  {runs(unit.id).map(({ day, nights, stay }) => (
                    <td key={day} colSpan={nights} className="h-10 border-t border-l p-0.5">
                      {stay ? (
                        <span title={`${stay.guestName}: ${formatDate(new Date(stay.from), locale)}${stay.to ? ` – ${formatDate(new Date(stay.to), locale)}` : ""}`}
                          className={cn("flex h-full items-center rounded-md px-1.5 font-medium", stay.inRoom ? "bg-success/20 text-success" : "bg-warning/20 text-warning")}>
                          <span className="truncate">{stay.guestName}</span>
                        </span>
                      ) : day < today ? null : (
                        <button type="button" aria-label={t("roomCalendarBook", { room: unit.label, date: formatDate(new Date(day), locale) })}
                          onClick={() => setPick({ propertyId: property.id, unitId: unit.id, date: day })}
                          className="flex size-full items-center justify-center rounded-md text-muted-foreground/40 hover:bg-primary/10 hover:text-primary focus-visible:bg-primary/10 focus-visible:text-primary">
                          <Plus className="size-3.5" />
                        </button>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="size-3 rounded-sm bg-success/30" />{t("statusCheckedIn")}</span>
        <span className="flex items-center gap-1.5"><span className="size-3 rounded-sm bg-warning/30" />{t("statusReserved")}</span>
      </p>
      {pick ? (
        <AddGuestStayDialogGlobal key={`${pick.unitId}|${pick.date}`} properties={properties} stays={stays}
          initialPropertyId={pick.propertyId} initialUnitId={pick.unitId} initialDate={pick.date} onClose={() => setPick(null)} />
      ) : null}
    </section>
  );
}
