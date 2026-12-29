import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { SiteHeader } from "@/components/site-header";
import { MobileTopBar } from "@/components/mobile/mobile-top-bar";
import { AdminProvider } from "@/components/admin-only";
import { MobileTabBar } from "@/components/mobile/mobile-tab-bar";
import { Suspense } from "react";
import { DashboardNotifications } from "@/components/dashboard/dashboard-notifications";
import { NotificationBell } from "@/components/notification-bell";
import { requireCurrentUser } from "@/lib/auth/session";
import { RentActionFeedback } from "@/components/properties/rent-action-feedback";
import { getNavCounts } from "@/lib/dashboard-data";
import { TakeMoneyFinder } from "@/components/take-money-finder";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireCurrentUser();

  const notifications = (
    <Suspense fallback={<NotificationBell items={[]} pending />}>
      <DashboardNotifications />
    </Suspense>
  );

  return (
    <AdminProvider admin={user.role === "ADMIN"}>
    <SidebarProvider>
      <RentActionFeedback />
      <TakeMoneyFinder />
      <div data-dashboard-navigation className="print:hidden">
        {/* Not awaited: the menu shows at once and its numbers arrive when ready. */}
        <AppSidebar owner={user.role === "ADMIN"} counts={getNavCounts()} />
      </div>
      <SidebarInset>
        <div data-dashboard-topbar className="hidden print:hidden md:block">
          <SiteHeader notifications={notifications} />
        </div>
        <div data-dashboard-topbar className="print:hidden md:hidden">
          <MobileTopBar notifications={notifications} />
        </div>
        <main className="flex min-w-0 flex-1 flex-col gap-4 p-4 pb-24 sm:p-6 sm:pb-24 md:pb-6 print:p-0">
          {children}
        </main>
        <div data-dashboard-navigation className="print:hidden md:hidden">
          <MobileTabBar />
        </div>
      </SidebarInset>
    </SidebarProvider>
    </AdminProvider>
  );
}
