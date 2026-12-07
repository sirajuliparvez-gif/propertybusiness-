import { getLocale, getTranslations } from "next-intl/server";
import { Plus } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { getDeletedProperties, getPropertiesList } from "@/lib/properties-data";
import { PropertiesGrid } from "@/components/properties/properties-grid";
import { RestorePropertyButton } from "@/components/properties/restore-property-button";
import { requireCurrentUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";

export default async function PropertiesPage() {
  const [t, locale, user, properties, deleted] = await Promise.all([
    getTranslations("Properties"), getLocale(), requireCurrentUser(), getPropertiesList(), getDeletedProperties(),
  ]);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <Button
          className="hidden md:inline-flex"
          render={<Link href="/properties/new" />}
          nativeButton={false}
        >
          <Plus className="size-4" />
          {t("newProperty")}
        </Button>
      </div>

      <PropertiesGrid properties={properties} />

      {deleted.length ? (
        <details className="rounded-lg border bg-card p-4 text-sm">
          <summary className="cursor-pointer font-medium">{t("deletedPropertiesTitle", { count: deleted.length })}</summary>
          <p className="mt-2 text-xs text-muted-foreground">{t("deletedPropertiesHint")}</p>
          <ul className="mt-3 divide-y">
            {deleted.map((property) => (
              <li key={property.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="font-medium">{property.name}</p>
                  <p className="text-xs text-muted-foreground">{t("deletedOn", { date: formatDate(property.deletedAt!, locale) })}</p>
                </div>
                {user.role === "ADMIN" ? <RestorePropertyButton propertyId={property.id} name={property.name} /> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
