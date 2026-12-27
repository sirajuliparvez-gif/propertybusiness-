import { getTranslations } from "next-intl/server";
import { getAllTenantsData } from "@/lib/tenants-data";
import { getAllTenants } from "@/lib/properties-data";
import { TenantsTable } from "@/components/properties/tenants-table";
import { MobileTenantsList } from "@/components/mobile/mobile-tenants-list";
import { AddTenantDialogGlobal } from "@/components/properties/add-tenant-dialog-global";
import { PageHeader } from "@/components/page-header";
import { isISODate } from "@/lib/move-out-date";

export default async function TenantsPage({ searchParams }: { searchParams: Promise<{ add?: string; tenant?: string; start?: string }> }) {
  const { add, tenant, start } = await searchParams;
  const openAddForm = add === "tenant";
  const t = await getTranslations("Properties");
  const [
    {
      tenants,
      propertiesWithVacantUnits,
    },
    existingTenants,
  ] = await Promise.all([getAllTenantsData(), getAllTenants()]);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6">
      <PageHeader
        title={t("tenants")}
        subtitle={t("tenantsPageSubtitle")}
        actions={propertiesWithVacantUnits.length > 0 ? (
          <AddTenantDialogGlobal
            key={`${openAddForm}-${tenant ?? ""}-${start ?? ""}`}
            properties={propertiesWithVacantUnits}
            existingTenants={existingTenants}
            dismissTo={openAddForm ? "/tenants" : undefined}
            initialTenantId={openAddForm ? tenant : undefined}
            initialStartDate={openAddForm && isISODate(start) ? start : undefined}
          />
        ) : null}
      />

      <MobileTenantsList tenants={tenants} directory />
      <div className="hidden md:block">
        <TenantsTable tenants={tenants} showPropertyColumn />
      </div>
    </div>
  );
}
