import { getTranslations } from "next-intl/server";
import { ChevronRight } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { prisma } from "@/lib/prisma";
import { requireCurrentUser } from "@/lib/auth/session";
import { formatTaka } from "@/lib/format";
import { dhakaTodayISO } from "@/lib/dhaka-time";
import { getNavCounts, getYearlyFinancials } from "@/lib/dashboard-data";
import { NavCountPill } from "@/components/nav-count";
import { MenuRecentPages } from "@/components/recent-pages-nav";
import { Card } from "@/components/ui/card";
import { SummaryCard, netTone } from "@/components/summary-card";
import { navGroups, SETTINGS_NAV_ITEM } from "@/lib/nav-menu";

async function getMenuData() {
  const yearStart = new Date(`${dhakaTodayISO().slice(0, 4)}-01-01`);
  const [yearly, ownerRentEntries] = await Promise.all([
    getYearlyFinancials(1),
    // No owner rent written down this year means the "profit" is really just income.
    prisma.transaction.count({ where: { type: "RENT_PAID_TO_OWNER", date: { gte: yearStart } } }),
  ]);

  return {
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
      <h1 className="text-2xl font-bold tracking-tight">{t("menuNavigate")}</h1>

      <SummaryCard
        label={t("menuYtdProfit")}
        value={formatTaka(data.ytdNet)}
        tone={netTone(data.ytdNet)}
        note={data.ownerRentMissing ? <span className="text-warning">{t("menuProfitMissingCosts")}</span> : undefined}
      />

      <MenuRecentPages />

      {groups.map((group) => (
        <section key={group.items[0].href} aria-label={group.label ? nav(group.label) : undefined}>
          {group.label ? (
            <h2 className="mb-2 text-sm font-semibold">{nav(group.label)}</h2>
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
