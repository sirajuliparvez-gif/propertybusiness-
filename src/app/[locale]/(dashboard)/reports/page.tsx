import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/page-header";
import { ReportsHub } from "@/components/properties/reports-hub";
import { requireCurrentUser } from "@/lib/auth/session";

export default async function ReportsPage() {
  const [t, user] = await Promise.all([getTranslations("Properties"), requireCurrentUser()]);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6">
      <PageHeader title={t("reportsPageTitle")} subtitle={t("reportsPageSubtitle")} />
      <ReportsHub admin={user.role === "ADMIN"} />
    </div>
  );
}
