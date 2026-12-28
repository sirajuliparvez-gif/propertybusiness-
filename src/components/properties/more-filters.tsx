"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { ListFilter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

// The dates and the market a list is narrowed to, behind one button. The button says how many
// are on, so a short list is never a surprise.
export function MoreFilters({ from, to, onDates, place, places, allPlace, onPlace }: {
  from: string;
  to: string;
  onDates: (from: string, to: string) => void;
  place?: string;
  // Left out (or empty) where the list is about one market only.
  places?: { id: string; name: string }[];
  // The value that means "every market".
  allPlace?: string;
  onPlace?: (place: string) => void;
}) {
  const t = useTranslations("Properties");
  const id = useId();
  const hasPlaces = !!places?.length && !!onPlace && allPlace != null;
  const active = (from || to ? 1 : 0) + (hasPlaces && place !== allPlace ? 1 : 0);

  return (
    <Popover>
      <PopoverTrigger render={<Button type="button" size="sm" variant="outline" className={active ? "h-8 border-primary text-primary" : "h-8"} />}>
        <ListFilter className="size-3.5" />
        {active ? t("filtersOn", { count: active }) : t("filters")}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-3 p-3">
        {hasPlaces ? (
          <div>
            <Label htmlFor={`${id}-place`} className="mb-1.5 text-xs text-muted-foreground">{t("propertyLabel")}</Label>
            <select id={`${id}-place`} value={place} onChange={(event) => onPlace(event.target.value)}
              className="h-9 w-full rounded-lg border bg-background px-2 text-sm">
              <option value={allPlace}>{t("allProperties")}</option>
              {places.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor={`${id}-from`} className="mb-1.5 text-xs text-muted-foreground">{t("dateRangeFrom")}</Label>
            <Input id={`${id}-from`} type="date" value={from} max={to || undefined} onChange={(event) => onDates(event.target.value, to)} />
          </div>
          <div>
            <Label htmlFor={`${id}-to`} className="mb-1.5 text-xs text-muted-foreground">{t("dateRangeTo")}</Label>
            <Input id={`${id}-to`} type="date" value={to} min={from || undefined} onChange={(event) => onDates(from, event.target.value)} />
          </div>
        </div>
        {active ? (
          <Button type="button" variant="ghost" size="sm" className="self-start"
            onClick={() => { onDates("", ""); if (hasPlaces) onPlace(allPlace); }}>
            {t("filtersClear")}
          </Button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
