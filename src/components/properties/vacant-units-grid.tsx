"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus as PlusIcon } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { AddTenantDialogGlobal } from "@/components/properties/add-tenant-dialog-global";
import { formatTaka } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PROPERTY_TYPE_KEYS, getTypeIcon, propertyTypeKey } from "@/lib/property-types";
import type { AllVacantUnitsData } from "@/lib/vacant-units-data";
import type { AllTenantsData } from "@/lib/tenants-data";

const ALL_TYPES = "ALL";

export function VacantUnitsGrid({
  properties,
  addTenantProperties,
  existingTenants,
}: {
  properties: AllVacantUnitsData["properties"];
  addTenantProperties: AllTenantsData["propertiesWithVacantUnits"];
  existingTenants: { id: string; name: string; contactInfo: string | null }[];
}) {
  const t = useTranslations("Properties");
  const [typeFilter, setTypeFilter] = useState(ALL_TYPES);

  const typeFilters = useMemo(() => {
    const present = new Set(properties.map((p) => propertyTypeKey(p.type)));
    return [
      { key: ALL_TYPES, label: t("filterAll") },
      ...PROPERTY_TYPE_KEYS.filter((key) => present.has(key)).map((key) => ({
        key: key as string,
        label: t(`typeOption_${key}`),
      })),
    ];
  }, [properties, t]);

  const filtered = useMemo(
    () => (typeFilter === ALL_TYPES ? properties : properties.filter((p) => propertyTypeKey(p.type) === typeFilter)),
    [properties, typeFilter]
  );

  if (properties.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">{t("noVacantUnits")}</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      {typeFilters.length > 2 ? (
        <div className="flex flex-wrap gap-1.5">
          {typeFilters.map((f) => (
            <button
              key={f.key}
              type="button"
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
      ) : null}

      <p className="text-sm text-muted-foreground">{t("vacantUnitsPressToAdd")}</p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {filtered.map((p) => {
          const TypeIcon = getTypeIcon(p.type);
          return (
            <Card key={p.id} className="gap-3 p-4">
              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <TypeIcon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <Link href={`/properties/${p.id}`} className="font-semibold break-words hover:underline">{p.name}</Link>
                  <p className="text-sm text-warning">{t("vacantOfTotal", { vacant: p.vacantUnits.length, total: p.totalUnits })}</p>
                  {p.address ? <p className="text-xs break-words text-muted-foreground">{p.address}</p> : null}
                </div>
              </div>
              {/* Each empty shop is its own button, so the tenant always lands in the shop that was pressed. */}
              <div className="flex flex-wrap gap-2">
                {p.vacantUnits.map((u) => (
                  <AddTenantDialogGlobal
                    key={u.id}
                    properties={addTenantProperties}
                    existingTenants={existingTenants}
                    initialPropertyId={p.id}
                    initialUnitId={u.id}
                    returnTo="/vacant-units"
                    trigger={
                      <button
                        type="button"
                        aria-label={t("addTenantToUnitLabel", { unit: u.unitLabel })}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-warning/30 bg-warning/10 px-3 text-sm font-medium text-foreground hover:bg-warning/20"
                      />
                    }
                  >
                    <PlusIcon className="size-3.5 text-warning" />
                    {u.unitLabel}
                    {u.expectedRent ? <span className="font-mono text-xs font-normal text-muted-foreground tabular-nums">{formatTaka(u.expectedRent)}</span> : null}
                  </AddTenantDialogGlobal>
                ))}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
