"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Search } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { formatTaka } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PROPERTY_TYPE_KEYS, getTypeIcon, propertyTypeKey } from "@/lib/property-types";
import type { getPropertiesList } from "@/lib/properties-data";

type Property = Awaited<ReturnType<typeof getPropertiesList>>[number];

export function PropertiesGrid({ properties }: { properties: Property[] }) {
  const t = useTranslations("Properties");
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string | null>(null);

  // Only the kinds this business has: a filter that finds nothing is a dead end.
  const typeFilters = [
    { key: null, label: t("filterAll") },
    ...PROPERTY_TYPE_KEYS.filter((key) => properties.some((p) => propertyTypeKey(p.type) === key)).map((key) => ({ key: key as string, label: t(`typeOption_${key}`) })),
  ];

  const filtered = useMemo(() => {
    const q = query.trim().normalize("NFC").toLowerCase();
    return properties.filter((p) => {
      if (typeFilter && propertyTypeKey(p.type) !== typeFilter) return false;
      if (!q) return true;
      return (
        p.name.normalize("NFC").toLowerCase().includes(q) ||
        p.address?.normalize("NFC").toLowerCase().includes(q) ||
        p.ownerName.normalize("NFC").toLowerCase().includes(q)
      );
    });
  }, [properties, query, typeFilter]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className={cn("flex flex-wrap gap-1.5", typeFilters.length <= 2 && "hidden")}>
          {typeFilters.map((f) => (
            <button
              key={f.key ?? "all"}
              type="button"
              aria-pressed={typeFilter === f.key}
              onClick={() => setTypeFilter(f.key)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition-colors max-md:px-3.5 max-md:py-2",
                typeFilter === f.key
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-input text-muted-foreground hover:bg-muted"
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        <InputGroup className="max-w-sm">
          <InputGroupAddon>
            <Search className="size-4 opacity-50" />
          </InputGroupAddon>
          <InputGroupInput
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("searchPlaceholder")}
          />
        </InputGroup>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            {query || typeFilter ? t("noSearchResults") : t("noProperties")}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
          {filtered.map((p) => {
            const vacant = p.totalUnits - p.occupiedUnits;
            const TypeIcon = getTypeIcon(p.type);
            return (
              <Link key={p.id} href={`/properties/${p.id}`} className="rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                <Card className="h-full gap-3 p-4 transition-colors hover:bg-muted/40">
                  <div className="flex items-start gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                      <TypeIcon className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold break-words">{p.name}</p>
                      {/* Said in words: "0/5" left people working out which number was which. */}
                      <p className={cn("text-sm", vacant > 0 ? "text-warning" : "text-muted-foreground")}>
                        {p.totalUnits === 0
                          ? t("unitsNone")
                          : vacant > 0
                            ? t("vacantOfTotal", { vacant, total: p.totalUnits })
                            : t("unitsAllRented", { total: p.totalUnits })}
                      </p>
                      {p.address ? <p className="truncate text-xs text-muted-foreground">{p.address}</p> : null}
                    </div>
                    {p.status === "ACTIVE" ? null : (
                      <Badge className="shrink-0 border-transparent bg-muted text-muted-foreground">{t("inactive")}</Badge>
                    )}
                  </div>
                  <dl className="mt-auto space-y-1 border-t pt-3 text-sm">
                    {p.totalUnits > 0 ? (
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-muted-foreground">{t("expectedIncome")}</dt>
                        <dd className="font-mono tabular-nums">{formatTaka(p.expectedIncome)}</dd>
                      </div>
                    ) : null}
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-muted-foreground">{t("leaseCost")}</dt>
                      <dd className="font-mono tabular-nums">{formatTaka(p.monthlyOwnerRent)}</dd>
                    </div>
                    {/* What came in minus what went out, not the two lines above, so it stands apart. */}
                    {p.netProfit !== 0 || p.collectedIncome !== 0 ? (
                      <div className="mt-2 flex items-baseline justify-between gap-3 border-t pt-2">
                        <dt className="text-muted-foreground">{t("netThisMonth")}</dt>
                        <dd className={cn("font-mono font-semibold tabular-nums", p.netProfit < 0 ? "text-destructive" : p.netProfit > 0 ? "text-success" : undefined)}>{formatTaka(p.netProfit)}</dd>
                      </div>
                    ) : null}
                  </dl>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
