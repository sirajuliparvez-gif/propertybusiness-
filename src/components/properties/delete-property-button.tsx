"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useSafeSubmit } from "@/hooks/use-safe-submit";
import { deleteProperty } from "@/lib/actions/properties";

export function DeletePropertyButton({ propertyId }: { propertyId: string }) {
  const t = useTranslations("Properties");
  const { isPending, onSubmit } = useSafeSubmit(t("deletedToast"));
  // Set when the server refused: shops here still have tenants.
  const [tenants, setTenants] = useState(0);

  return (
    <Dialog onOpenChange={(open) => { if (!open) setTenants(0); }}>
      <DialogTrigger render={<Button variant="destructive" size="sm" />}>
        <Trash2 className="size-3.5" />
        {t("delete")}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("confirmDeleteTitle")}</DialogTitle>
          <DialogDescription>{t("confirmDeleteDesc")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit(deleteProperty, (result) => setTenants(result.tenants))}>
          <input type="hidden" name="propertyId" value={propertyId} />
          {tenants > 0 ? (
            <p role="alert" className="mb-3 flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {t("deletePropertyHasTenants", { count: tenants })}
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>
              {t("cancel")}
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={isPending || tenants > 0}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t("delete")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
