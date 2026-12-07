"use client";

import { useTranslations } from "next-intl";
import { Building2, ChevronRight, History, UserRound } from "lucide-react";
import { Link, usePathname } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { useRecentPages, type RecentPage } from "@/lib/recent-pages";

const icon = (page: RecentPage) => (page.kind === "tenant" ? UserRound : Building2);

// The sidebar's "recently opened": hidden until something has been opened on this device.
// Hidden too when the sidebar is folded to icons, where five look-alike icons would only confuse.
export function SidebarRecentPages() {
  const t = useTranslations("Nav");
  const pathname = usePathname();
  const pages = useRecentPages();
  if (!pages.length) return null;
  return (
    <SidebarGroup role="group" aria-label={t("recentPages")} className="py-1 group-data-[collapsible=icon]:hidden">
      <SidebarGroupLabel className="h-6 gap-1.5"><History className="size-3" />{t("recentPages")}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {pages.map((page) => {
            const Icon = icon(page);
            return (
              <SidebarMenuItem key={page.href}>
                <SidebarMenuButton size="sm" isActive={pathname === page.href} tooltip={page.label}
                  render={<Link href={page.href} prefetch={false} title={page.detail ? `${page.label} · ${page.detail}` : page.label} />}>
                  <Icon />
                  <span>{page.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

// The phone Menu page's "recently opened", in the same card style as the other groups.
export function MenuRecentPages() {
  const t = useTranslations("Nav");
  const pages = useRecentPages();
  if (!pages.length) return null;
  return (
    <section aria-label={t("recentPages")}>
      <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("recentPages")}</h2>
      <Card className="overflow-hidden p-0">
        <ul className="divide-y">
          {pages.map((page) => {
            const Icon = icon(page);
            return (
              <li key={page.href}>
                <Link href={page.href} prefetch={false} className="flex items-center gap-3 px-4 py-3 transition-colors active:bg-muted/60">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{page.label}</span>
                    {page.detail ? <span className="block truncate text-xs text-muted-foreground">{page.detail}</span> : null}
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}
