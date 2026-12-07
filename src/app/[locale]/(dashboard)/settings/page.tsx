import { getTranslations } from "next-intl/server";
import { Languages, SunMoon, Info, UserCircle, ScrollText } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { LanguageSetting } from "@/components/settings/language-setting";
import { ThemeSetting } from "@/components/settings/theme-setting";
import { LogoutButton } from "@/components/auth/logout-button";
import { requireCurrentUser } from "@/lib/auth/session";

export default async function SettingsPage() {
  const t = await getTranslations("Settings");
  const tAuth = await getTranslations("Auth");
  const user = await requireCurrentUser();

  return (
    <div className="mx-auto flex w-full max-w-2xl min-w-0 flex-1 flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
              <UserCircle className="size-3.5" />
            </span>
            {t("accountTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">{user.name}</p>
            <p className="text-xs text-muted-foreground">{user.email}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {tAuth("loggedInAs")}: {tAuth(user.role === "ADMIN" ? "roleAdmin" : "roleManager")}
            </p>
          </div>
          <LogoutButton variant="full" />
        </CardContent>
      </Card>

      {user.role === "ADMIN" ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
                <ScrollText className="size-3.5" />
              </span>
              {t("auditLogTitle")}
            </CardTitle>
            <CardDescription>{t("auditLogDesc")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/audit-log" className={buttonVariants({ variant: "outline", size: "sm" })}>{t("auditLogOpen")}</Link>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
              <Languages className="size-3.5" />
            </span>
            {t("languageTitle")}
          </CardTitle>
          <CardDescription>{t("languageDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <LanguageSetting />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
              <SunMoon className="size-3.5" />
            </span>
            {t("themeTitle")}
          </CardTitle>
          <CardDescription>{t("themeDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ThemeSetting />
        </CardContent>
      </Card>

      <Card className="border-none">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
              <Info className="size-3.5" />
            </span>
            {t("aboutTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">{t("aboutDesc")}</p>
        </CardContent>
      </Card>
    </div>
  );
}
