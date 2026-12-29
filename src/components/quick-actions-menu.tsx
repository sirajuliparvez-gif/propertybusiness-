"use client";

import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useIsAdmin } from "@/components/admin-only";
import { quickActions } from "@/lib/quick-actions";
import { openTakeMoney } from "@/components/take-money-finder";

// The computer's "+ New task" button at the top of the sidebar: start any common job from any page.
// The phone's "+" sheet shows the same list.
export function QuickActionsMenu() {
  const t = useTranslations("Nav");
  const admin = useIsAdmin();
  return (
    <DropdownMenu>
      <SidebarMenuButton
        render={<DropdownMenuTrigger />}
        tooltip={t("quickActionsButton")}
        className="bg-primary font-semibold text-primary-foreground shadow-(--shadow-sm) hover:bg-primary/90 hover:text-primary-foreground active:bg-primary/90 active:text-primary-foreground data-popup-open:bg-primary/90 data-popup-open:text-primary-foreground"
      >
        <Plus strokeWidth={2.4} />
        <span>{t("quickActionsButton")}</span>
      </SidebarMenuButton>
      <DropdownMenuContent side="right" align="start" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("quickActionsHint")}</DropdownMenuLabel>
          {quickActions(admin).map((action) => (
            <DropdownMenuItem key={action.href} className="gap-2.5 py-1.5"
              {...(action.opens ? { onClick: openTakeMoney } : { render: <Link href={action.href} prefetch={false} /> })}>
              <span className={`flex size-7 shrink-0 items-center justify-center rounded-md ${action.tone}`}>
                <action.icon className="size-4" />
              </span>
              {t(action.label)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
