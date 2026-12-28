import { getTranslations } from "next-intl/server";
import { Building2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { formatTaka } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Link } from "@/i18n/navigation";
import { RentSummary } from "@/components/properties/rent-summary";
import type { DashboardData } from "@/app/[locale]/(dashboard)/page";

export async function MobileDashboard({ data }: { data: DashboardData }) {
  const t = await getTranslations("Dashboard");

  const topProperties = [...data.propertyPerformance]
    .sort((a, b) => b.net - a.net)
    .slice(0, 5);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4 md:hidden">

      <RentSummary
        month={data.selectedMonth}
        totalDue={data.rentCollection.totalDue}
        totalCollected={data.rentCollection.totalCollected}
        totalRemaining={data.rentCollection.totalRemaining}
        collectionRate={data.rentCollection.collectionRate}
        cash={data.rentCollection.cash}
        billCash={data.rentCollection.billCash}
      />

      {topProperties.length > 0 ? (
        <div>
          <p className="mb-2 text-sm font-semibold">
            {t("mostProfit")}
          </p>
          <Card className="overflow-hidden p-0">
            <ul className="divide-y">
              {topProperties.map((p) => (
                <li key={p.id}>
                  <Link href={`/properties/${p.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors active:bg-muted/60">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
                    <Building2 className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                  <span
                    className={cn(
                      "shrink-0 font-mono text-sm font-semibold tabular-nums",
                      p.net >= 0 ? "text-success" : "text-destructive"
                    )}
                  >
                    {formatTaka(p.net)}
                  </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
