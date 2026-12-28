"use client";

import { useTranslations } from "next-intl";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/confirm-action";
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { restoreProperty } from "@/lib/actions/properties";

// Brings a market that was taken off the list back.
export function RestorePropertyButton({ propertyId, name }: { propertyId: string; name: string }) {
  const t = useTranslations("Properties");
  const { isPending, run } = useSafeSubmit(t("restoredToast"));

  function restore() {
    const formData = new FormData();
    formData.set("propertyId", propertyId);
    run(() => restoreProperty(formData));
  }

  return (
    <ConfirmAction
      trigger={<Button type="button" variant="outline" size="sm" />}
      title={t("confirmRestoreTitle", { name })}
      description={t("confirmRestoreDesc")}
      confirmLabel={t("restoreProperty")}
      destructive={false}
      pending={isPending}
      onConfirm={restore}
    >
      <RotateCcw className="size-3.5" />
      {t("restoreProperty")}
    </ConfirmAction>
  );
}
