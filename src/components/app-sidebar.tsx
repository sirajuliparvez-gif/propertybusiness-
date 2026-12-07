"use client";

import { Suspense } from "react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { Link, usePathname } from "@/i18n/navigation";
import { Settings } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

import { navGroups, type NavCounts, type NavItem } from "@/lib/nav-menu";
import { NavCount } from "@/components/nav-count";
import { SidebarRecentPages } from "@/components/recent-pages-nav";
import { QuickActionsMenu } from "@/components/quick-actions-menu";

export function AppSidebar({ owner = false, counts }: {
  // Shows the owner's own report; the page itself also refuses anyone else.
  owner?: boolean;
  // Work waiting beside a few items; arrives after the menu itself.
  counts?: Promise<NavCounts | null>;
}) {
  const t = useTranslations("Nav");
  const pathname = usePathname();
  // The same list the phone's Menu page shows, with its words looked up here.
  const groups = navGroups({ owner }).map((group) => ({
    label: group.label ? t(group.label) : undefined,
    items: group.items.map((item): NavItem => ({ ...item, label: t(item.label) })),
  }));
  const items = groups.flatMap((group) => group.items);
  const currentPage = items.find((item) => item.href === pathname);
  // A page inside a section lights up the closest item: a voucher lights "vouchers", not "transactions".
  const activeItem = currentPage ?? items
    .filter((item) => pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link href="/" />}>
              <div className="flex aspect-square size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white shadow-(--shadow-sm)">
                <Image src="/logo.jpg" alt="" width={32} height={32} className="size-full object-contain" />
              </div>
              <span className="truncate font-semibold">{t("brand")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem className="mt-1">
            <QuickActionsMenu />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent className="group-data-[collapsible=icon]:overflow-x-hidden group-data-[collapsible=icon]:overflow-y-auto">
        {groups.map(({ label, items }) => (
          <SidebarGroup
            key={items[0].href}
            role={label ? "group" : undefined}
            aria-label={label}
            className="py-1"
          >
            {label ? (
              <SidebarGroupLabel className="h-6 group-data-[collapsible=icon]:-mt-6">
                {label}
              </SidebarGroupLabel>
            ) : null}
            <SidebarGroupContent>
              <SidebarMenu>
                {items.map((item) => (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      isActive={item === activeItem}
                      tooltip={item.label}
                      render={
                        <Link
                          href={item.href}
                          prefetch={item.prefetch}
                          aria-current={item === currentPage ? "page" : undefined}
                        />
                      }
                    >
                      <item.icon />
                      <span>{item.label}</span>
                      {item.count && counts ? (
                        <Suspense fallback={null}><NavCount name={item.count} counts={counts} /></Suspense>
                      ) : null}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
        <SidebarRecentPages />
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={pathname === "/settings"}
              tooltip={t("settings")}
              render={<Link href="/settings" aria-current={pathname === "/settings" ? "page" : undefined} />}
            >
              <Settings />
              <span>{t("settings")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
