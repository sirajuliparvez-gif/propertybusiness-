import { getTranslations } from "next-intl/server";
import { ArrowLeftRight, BarChart3, BookOpen, Building2, CalendarCheck, ChevronRight, Crown, FileText, HandCoins, HardHat, Zap } from "lucide-react";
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
    { href: "/reports/rent-months", key: "RentMonths", icon: CalendarCheck, adminOnly: false },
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
  const [t, story] = await Promise.all([getTranslations("Properties"), getTranslations("MonthStory")]);
  return (
    <nav aria-label={t("reportsHubTitle")} className="grid gap-5 lg:grid-cols-3 lg:items-start">
      {/* The one page that answers most questions, before the reports it is made of. */}
      <Link href="/reports/month" className="flex items-center gap-4 rounded-xl border border-primary/40 bg-primary/5 p-4 transition-colors hover:bg-primary/10 active:bg-primary/10 lg:col-span-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground"><BookOpen aria-hidden className="size-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-lg font-semibold">{story("title")}</span>
          <span className="block text-sm text-muted-foreground">{story("hubWhen")}</span>
        </span>
        <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      </Link>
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
