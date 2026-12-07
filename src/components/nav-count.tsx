"use client";

import { use } from "react";
import { cn } from "@/lib/utils";
import type { NavCountKey, NavCounts } from "@/lib/nav-menu";

// Money owed in red, empty shops in amber. Nothing at all when the count is zero.
export function NavCountPill({ name, value, className }: { name: NavCountKey; value: number; className?: string }) {
  if (value <= 0) return null;
  return (
    <span
      data-testid={`nav-count-${name}`}
      className={cn(
        "ms-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
        name === "vacantUnits" ? "bg-warning/15 text-warning" : "bg-destructive/12 text-destructive",
        className,
      )}
    >
      {value > 99 ? "99+" : value}
    </span>
  );
}

// The sidebar's number: waits for the counts the layout started loading, without holding up the menu.
export function NavCount({ name, counts }: { name: NavCountKey; counts: Promise<NavCounts | null> }) {
  const value = use(counts)?.[name] ?? 0;
  return <NavCountPill name={name} value={value} className="group-data-[collapsible=icon]:hidden" />;
}
