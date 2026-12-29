import { getTranslations } from "next-intl/server";
import { SearchX } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { buttonVariants } from "@/components/ui/button";

// A tenant, bill or market that was deleted, or an old link: said in the app's own language, with
// the menu still there and a way back.
export default async function NotFoundPage() {
  const t = await getTranslations("Auth");

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <SearchX className="size-6" />
      </span>
      <h1 className="text-xl font-bold tracking-tight">{t("notFoundTitle")}</h1>
      <p className="text-sm text-muted-foreground">{t("notFoundBody")}</p>
      <Link href="/" className={buttonVariants()}>{t("backToDashboard")}</Link>
    </div>
  );
}
