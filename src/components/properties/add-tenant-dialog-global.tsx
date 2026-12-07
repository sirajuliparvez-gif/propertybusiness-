"use client";

import { useState, type ReactElement, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { AddTenantForm, type AddTenantProperty, type ExistingTenant } from "@/components/properties/add-tenant-form";

export function AddTenantDialogGlobal({
  properties,
  existingTenants,
  initialPropertyId,
  initialUnitId,
  initialTenantId,
  initialStartDate,
  returnTo,
  triggerClassName,
  dismissTo,
  trigger,
  children,
}: {
  properties: AddTenantProperty[];
  existingTenants: ExistingTenant[];
  // Pre-selects a property/unit (e.g. a shop pressed on the Vacant Units page) instead of always
  // defaulting to the first one.
  initialPropertyId?: string;
  initialUnitId?: string;
  // Pre-selects a tenant already on record and a start date — the "seat in another shop" link
  // shown after a move-out.
  initialTenantId?: string;
  initialStartDate?: string;
  returnTo?: string;
  triggerClassName?: string;
  // When set, the dialog opens straight away (a "+" shortcut link) and goes back here on close.
  dismissTo?: string;
  // Another element to open the form with, holding `children`, in place of the "Add tenant" button.
  trigger?: ReactElement;
  children?: ReactNode;
}) {
  const t = useTranslations("Properties");
  const router = useRouter();
  const [open, setOpen] = useState(dismissTo != null);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next && dismissTo) router.replace(dismissTo, { scroll: false });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {trigger ? (
        <DialogTrigger render={trigger}>{children}</DialogTrigger>
      ) : (
        <DialogTrigger render={<Button size="sm" className={triggerClassName} />}>
          <Plus className="size-3.5" />
          {t("addTenant")}
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("addTenant")}</DialogTitle>
        </DialogHeader>
        {open ? (
          <AddTenantForm
            properties={properties}
            existingTenants={existingTenants}
            initialPropertyId={initialPropertyId}
            initialUnitId={initialUnitId}
            initialTenantId={initialTenantId}
            initialStartDate={initialStartDate}
            returnTo={returnTo ?? "/tenants"}
            onCancel={() => handleOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
