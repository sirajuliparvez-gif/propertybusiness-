import { getTranslations } from "next-intl/server";
import { ArrowLeftRight, BarChart3, Building2, ChevronRight, Crown, FileText, HandCoins, HardHat, Zap } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";

// Every report in one place, grouped by the question it answers, each with a line on when to
// open it.
const GROUPS = [
  { title: "reportsGroupArrears", reports: [
    { href: "/rent/arrears", key: "Arrears", icon: HandCoins, adminOnly: false },
    { href: "/utility-bills/arrears", key: "UtilityArrears", icon: Zap, adminOnly: false },
  ] },
  { title: "reportsGroupMonthly", reports: [
    { href: "/rent/report", key: "MonthRent", icon: FileText, adminOnly: false },
    { href: "/utility-bills/report", key: "Utility", icon: Zap, adminOnly: false },
    { href: "/employees/report", key: "Salary", icon: HardHat, adminOnly: false },
  ] },
  { title: "reportsGroupMoney", reports: [
    { href: "/reports/profit", key: "Profit", icon: BarChart3, adminOnly: false },
    { href: "/reports/market", key: "Market", icon: Building2, adminOnly: false },
    { href: "/transactions/report", key: "Transactions", icon: ArrowLeftRight, adminOnly: false },
    { href: "/owner-report", key: "Owner", icon: Crown, adminOnly: true },
  ] },
] as const;

export async function ReportsHub({ admin }: { admin: boolean }) {
  const t = await getTranslations("Properties");
  return (
    <nav aria-label={t("reportsHubTitle")} className="grid gap-5 lg:grid-cols-3 lg:items-start">
      {GROUPS.map((group) => (
        <section key={group.title}>
          <h2 className="mb-2 text-sm font-semibold">{t(group.title)}</h2>
          <Card className="overflow-hidden p-0">
            <ul className="divide-y">
              {group.reports.filter((report) => admin || !report.adminOnly).map(({ href, key, icon: Icon }) => (
                <li key={key}>
                  <Link href={href} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/60 active:bg-muted/60">
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{t(`reportsHub${key}Title`)}</span>
                      <span className="block text-xs text-muted-foreground">{t(`reportsHub${key}When`)}</span>
                    </span>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ))}
    </nav>
  );
}
