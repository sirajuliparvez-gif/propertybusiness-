"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useIsAdmin } from "@/components/admin-only";
import { quickActions } from "@/lib/quick-actions";
import { openTakeMoney } from "@/components/take-money-finder";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";

// The phone's "+" sheet: the same jobs as the computer's "+ New task" button (quick-actions.ts).
export function QuickActionsSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const nav = useTranslations("Nav");
  const admin = useIsAdmin();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[90dvh] overflow-y-auto rounded-t-2xl pb-[calc(env(safe-area-inset-bottom)+0.5rem)]">
        <SheetHeader>
          <SheetTitle>{nav("quickActionsButton")}</SheetTitle>
          <SheetDescription>{nav("quickActionsHint")}</SheetDescription>
        </SheetHeader>
        <div className="grid grid-cols-2 gap-3 px-4 pb-4">
          {quickActions(admin).map((action) => {
            const tile = "flex flex-col items-center gap-2 rounded-xl bg-muted/50 p-4 text-center transition-colors active:bg-muted";
            const inside = (
              <>
                <span className={`flex size-10 items-center justify-center rounded-lg ${action.tone}`}>
                  <action.icon className="size-5" />
                </span>
                <span className="text-xs font-medium">{nav(action.label)}</span>
              </>
            );
            return action.opens ? (
              <button key={action.href} type="button" className={tile} onClick={() => { onOpenChange(false); openTakeMoney(); }}>
                {inside}
              </button>
            ) : (
              <Link key={action.href} href={action.href} onClick={() => onOpenChange(false)} className={tile}>
                {inside}
              </Link>
            );
          })}
        </div>
      </SheetContent>
    </Sheet>
  );
}
