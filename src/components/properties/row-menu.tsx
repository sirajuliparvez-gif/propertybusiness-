"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { MoreHorizontal } from "lucide-react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { Button } from "@/components/ui/button";

// The less-used buttons of a list row, behind one "more" button and written out in words.
// The list stays in the page once opened: some of its buttons open a dialog of their own,
// which would vanish with it.
export function RowMenu({ children }: { children: ReactNode }) {
  const t = useTranslations("Properties");
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={(next) => { setOpen(next); if (next) setOpened(true); }}>
      <PopoverPrimitive.Trigger render={<Button type="button" variant="ghost" size="sm" />}>
        <MoreHorizontal className="size-3.5" />{t("rowMore")}
      </PopoverPrimitive.Trigger>
      {opened ? (
        <PopoverPrimitive.Portal keepMounted>
          <PopoverPrimitive.Positioner align="end" sideOffset={4} className="isolate z-50">
            <PopoverPrimitive.Popup
              onClick={(event) => {
                // Only a press on the list itself closes it; presses inside a dialog it opened
                // also arrive here.
                if ((event.target as HTMLElement).closest("button, a") && event.currentTarget.contains(event.target as Node)) setOpen(false);
              }}
              className="flex min-w-44 flex-col gap-0.5 rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden [&_a]:w-full [&_a]:justify-start [&_button]:w-full [&_button]:justify-start [&>div]:flex-col [&>div]:items-stretch"
            >
              {children}
            </PopoverPrimitive.Popup>
          </PopoverPrimitive.Positioner>
        </PopoverPrimitive.Portal>
      ) : null}
    </PopoverPrimitive.Root>
  );
}
