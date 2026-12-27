import { getTranslations } from "next-intl/server";
import { getAllVacantUnitsData } from "@/lib/vacant-units-data";
import { getAllTenants } from "@/lib/properties-data";
import { VacantUnitsGrid } from "@/components/properties/vacant-units-grid";
import { PageHeader } from "@/components/page-header";
import { SummaryCard } from "@/components/summary-card";
import { formatTaka } from "@/lib/format";

export default async function VacantUnitsPage() {
  const t = await getTranslations("Properties");
  const [{ properties, totalVacant, potentialMonthlyLoss, longestVacantDays, occupancyRate }, existingTenants] =
    await Promise.all([getAllVacantUnitsData(), getAllTenants()]);

  // AddTenantDialogGlobal's cascading picker needs this exact shape — built
  // straight from the vacancy data already fetched, no extra query needed.
  const addTenantProperties = properties.map((p) => ({
    id: p.id,
    name: p.name,
    units: p.vacantUnits.map((u) => ({
      id: u.id,
      label: u.unitLabel,
      unitTypeLabel: u.unitTypeLabel,
      tenantDefaultRentAmount: u.expectedRent,
      tenantDefaultDownpaymentAmount: u.expectedDownpayment,
    })),
  }));

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6">
      <PageHeader title={t("vacantUnitsListTitle")} subtitle={t("vacantUnitsPageSubtitle")} />

      <SummaryCard
        label={t("vacantUnitsCount")}
        value={String(totalVacant)}
        tone={totalVacant > 0 ? "warning" : "default"}
        progress={{ pct: occupancyRate, label: t("occupancy") }}
        note={`${t("occupancy")} ${occupancyRate}%`}
        items={[
          { label: t("potentialMonthlyLoss"), value: formatTaka(potentialMonthlyLoss), tone: potentialMonthlyLoss > 0 ? "destructive" : "default" },
          { label: t("longestVacantUnit"), value: longestVacantDays != null ? t("vacantDays", { count: longestVacantDays }) : "—" },
        ]}
      />

      <VacantUnitsGrid
        properties={properties}
        addTenantProperties={addTenantProperties}
        existingTenants={existingTenants}
      />
    </div>
  );
}
