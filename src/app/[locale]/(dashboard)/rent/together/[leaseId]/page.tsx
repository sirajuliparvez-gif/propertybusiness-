import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CombinedRentForm } from "@/components/properties/combined-rent-form";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireCurrentUser } from "@/lib/auth/session";
import { getCombinedRentDue } from "@/lib/combined-rent-data";
import { isPaymentMonth } from "@/lib/payment-month";

export default async function CombinedRentPage({ params, searchParams }: {
  params: Promise<{ leaseId: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  await requireCurrentUser();
  const { leaseId } = await params;
  const { month } = await searchParams;
  const due = await getCombinedRentDue(leaseId, month);
  if (!due) notFound();
  const t = await getTranslations("Properties");
  const selected = month && isPaymentMonth(month) ? month : "";

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <Button variant="outline" size="sm" className="self-start" render={<Link href={selected ? `/rent?month=${selected}` : "/rent"} />} nativeButton={false}>
        {t("receiptBack")}
      </Button>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{due.tenantName}</h1>
        <p className="font-mono text-base">{t("cashMemoUnit")}: {due.units}</p>
        <p className="text-sm text-muted-foreground">{due.propertyName}</p>
      </div>
      {due.lines.length ? (
        <CombinedRentForm leaseId={leaseId} month={selected} lines={due.lines} />
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("togetherNoDue")}</p>
      )}
    </div>
  );
}
