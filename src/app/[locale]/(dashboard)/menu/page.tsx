import { getTranslations } from "next-intl/server";
import { Building2, ChevronRight, Users, Wallet } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { prisma } from "@/lib/prisma";
import { requireCurrentUser } from "@/lib/auth/session";
import { formatTaka } from "@/lib/format";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { getNavCounts, getYearlyFinancials } from "@/lib/dashboard-data";
import { NavCountPill } from "@/components/nav-count";
import { MenuRecentPages } from "@/components/recent-pages-nav";
import { Card, CardContent } from "@/components/ui/card";
import { navGroups, SETTINGS_NAV_ITEM } from "@/lib/nav-menu";

async function getMenuData() {
  const yearStart = new Date(`${dhakaTodayISO().slice(0, 4)}-01-01`);
  const [activeProperties, activeTenantLeases, yearly, ownerRentEntries] = await Promise.all([
    prisma.property.count({ where: { status: "ACTIVE" } }),
    prisma.tenantLease.count({ where: { status: "ACTIVE" } }),
    getYearlyFinancials(1),
    // No owner rent written down this year means the "profit" is really just income.
    prisma.transaction.count({ where: { type: "RENT_PAID_TO_OWNER", date: { gte: yearStart } } }),
  ]);

  return {
    activeProperties,
    activeTenantLeases,
    ytdNet: yearly[0]?.net ?? 0,
    ownerRentMissing: ownerRentEntries === 0,
  };
}

export default async function MenuPage() {
  const t = await getTranslations("Mobile");
  const nav = await getTranslations("Nav");
  const [data, user, counts] = await Promise.all([getMenuData(), requireCurrentUser(), getNavCounts()]);

  // The same list as the computer's sidebar, group by group, with settings last.
  const groups = navGroups({ owner: user.role === "ADMIN" });
  groups[groups.length - 1] = { ...groups[groups.length - 1], items: [...groups[groups.length - 1].items, SETTINGS_NAV_ITEM] };

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6 md:hidden">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {t("menuNavigate")}
        </p>
        <h1 className="text-2xl font-bold tracking-tight">{nav("brand")}</h1>
      </div>

      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {t("menuQuickStats")}
        </p>
        <Card className="mb-3 border-none">
          <CardContent className="flex items-center gap-3 p-4">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
              <Wallet className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted-foreground">{t("menuYtdProfit")}</p>
              <p
                className={`truncate font-mono text-xl font-bold tabular-nums ${
                  data.ytdNet >= 0 ? "text-success" : "text-destructive"
                }`}
              >
                {formatTaka(data.ytdNet)}
              </p>
              {data.ownerRentMissing ? (
                <p className="mt-1 text-xs text-warning">{t("menuProfitMissingCosts")}</p>
              ) : null}
            </div>
          </CardContent>
        </Card>
        <div className="grid grid-cols-2 gap-3">
          <Card className="border-none">
            <CardContent className="flex flex-col items-center gap-1 p-3 text-center">
              <Building2 className="size-4 text-blue-600 dark:text-blue-400" />
              <span className="font-mono text-lg font-bold tabular-nums">
                {data.activeProperties}
              </span>
              <span className="text-[10px] leading-tight text-muted-foreground">
                {t("menuTotalProperties")}
              </span>
            </CardContent>
          </Card>
          <Card className="border-none">
            <CardContent className="flex flex-col items-center gap-1 p-3 text-center">
              <Users className="size-4 text-violet-600 dark:text-violet-400" />
              <span className="font-mono text-lg font-bold tabular-nums">
                {data.activeTenantLeases}
              </span>
              <span className="text-[10px] leading-tight text-muted-foreground">
                {t("menuTotalTenants")}
              </span>
            </CardContent>
          </Card>
        </div>
      </div>

      <MenuRecentPages />

      {groups.map((group) => (
        <section key={group.items[0].href} aria-label={group.label ? nav(group.label) : undefined}>
          {group.label ? (
            <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{nav(group.label)}</h2>
          ) : null}
          <Card className="overflow-hidden p-0">
            <ul className="divide-y">
              {group.items.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    prefetch={item.prefetch}
                    className="flex items-center gap-3 px-4 py-3.5 transition-colors active:bg-muted/60"
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
                      <item.icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">
                      {nav(item.label)}
                    </span>
                    {item.count && counts ? <NavCountPill name={item.count} value={counts[item.count]} /> : null}
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ))}
    </div>
  );
}
