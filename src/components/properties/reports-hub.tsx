import { getTranslations } from "next-intl/server";
import { BarChart3, Building2, FileText, HandCoins, HardHat, ArrowLeftRight, Zap } from "lucide-react";
import { Link } from "@/i18n/navigation";

// Every report in one place, each with a line on when to open it — the sidebar used to
// list several with near-identical names and no hint which one answers what.
const REPORTS = [
  { href: "/rent/arrears", key: "Arrears", icon: HandCoins },
  { href: "/rent/report", key: "MonthRent", icon: FileText },
  { href: "/reports/market", key: "Market", icon: Building2 },
  { href: "#profit", key: "Profit", icon: BarChart3 },
  { href: "/utility-bills/report", key: "Utility", icon: Zap },
  { href: "/utility-bills/arrears", key: "UtilityArrears", icon: Zap },
  { href: "/transactions/report", key: "Transactions", icon: ArrowLeftRight },
  { href: "/employees/report", key: "Salary", icon: HardHat },
] as const;

export async function ReportsHub() {
  const t = await getTranslations("Properties");
  return (
    <nav aria-label={t("reportsHubTitle")} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 print:hidden">
      {REPORTS.map(({ href, key, icon: Icon }) => {
        const body = (
          <>
            <span className="flex items-center gap-2 font-semibold">
              <Icon className="size-4 shrink-0 text-primary" />
              {t(`reportsHub${key}Title`)}
            </span>
            <span className="text-xs text-muted-foreground">{t(`reportsHub${key}When`)}</span>
          </>
        );
        const className = "flex flex-col gap-1 rounded-lg border bg-card p-3 text-sm transition-colors hover:bg-accent";
        return href.startsWith("#")
          ? <a key={key} href={href} className={className}>{body}</a>
          : <Link key={key} href={href} className={className}>{body}</Link>;
      })}
    </nav>
  );
}
