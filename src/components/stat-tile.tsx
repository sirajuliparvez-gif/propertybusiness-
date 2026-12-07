import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

// The icon's colour carries meaning only: green for money in, amber for a warning, red for
// money owed. Every other tile stays grey (the other keys are kept so callers need not change).
const NEUTRAL = "bg-muted text-muted-foreground";
const toneStyles = {
  default: NEUTRAL,
  violet: NEUTRAL,
  teal: NEUTRAL,
  success: "bg-success/12 text-success",
  warning: "bg-warning/12 text-warning",
  destructive: "bg-destructive/12 text-destructive",
} as const;

export function StatTile({
  label,
  value,
  icon: Icon,
  tone = "default",
  hint,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  tone?: keyof typeof toneStyles;
  hint?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl bg-card p-4 ring-1 ring-(--card-ring) shadow-(--shadow-sm)">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-muted-foreground">
          {label}
        </span>
        <div
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-lg",
            toneStyles[tone]
          )}
        >
          <Icon className="size-4" />
        </div>
      </div>
      <div className="mt-3 font-mono text-2xl font-bold tracking-tight tabular-nums">
        {value}
      </div>
      {hint ? (
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
