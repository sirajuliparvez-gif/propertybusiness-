import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const TONES = {
  default: "text-foreground",
  success: "text-success",
  warning: "text-warning",
  destructive: "text-destructive",
} as const;
export type SummaryTone = keyof typeof TONES;
// Money made: green, lost: red, nothing yet: plain.
export const netTone = (net: number): SummaryTone => (net > 0 ? "success" : net < 0 ? "destructive" : "default");
export type SummaryItem = { label: string; value: string; tone?: SummaryTone; hint?: ReactNode; href?: string };

// The top of a page in one card: one figure that leads, how far along it is, and the few
// figures behind it. In a narrow card those are plain lines, in a wide one they sit side by side.
export function SummaryCard({ label, value, tone = "default", note, progress, items = [], children, className }: {
  label: string;
  value: string;
  tone?: SummaryTone;
  note?: ReactNode;
  // Per cent done, and what it measures (read out by screen readers).
  progress?: { pct: number; label: string };
  items?: SummaryItem[];
  children?: ReactNode;
  className?: string;
}) {
  const pct = progress ? Math.max(0, Math.min(100, Math.round(progress.pct))) : 0;
  return (
    <Card className={cn("@container gap-3 p-4", className)}>
      <div className={cn("grid gap-3", items.length > 0 && "@3xl:grid-cols-[minmax(14rem,2fr)_5fr] @3xl:items-center @3xl:gap-8")}>
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <p className={cn("mt-0.5 font-mono text-2xl font-bold tracking-tight tabular-nums", TONES[tone])}>{value}</p>
          {progress ? (
            <div
              className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label={progress.label}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
            >
              <div className="h-full rounded-full bg-success" style={{ width: `${pct}%` }} />
            </div>
          ) : null}
          {note ? <div className="mt-1.5 text-xs text-muted-foreground">{note}</div> : null}
        </div>
        {items.length > 0 ? (
          <dl
            className={cn(
              "grid divide-y border-t @md:gap-4 @md:divide-y-0 @md:pt-3 @3xl:border-t-0 @3xl:pt-0",
              // Four figures would squeeze each other in a half-width card, so they go two by two.
              items.length > 3 ? "@md:grid-cols-2 @3xl:grid-cols-4" : "@md:auto-cols-fr @md:grid-flow-col"
            )}
          >
            {items.map((item) => (
              <div key={item.label} className="flex items-baseline justify-between gap-3 py-2 last:pb-0 @md:flex-col @md:justify-start @md:gap-0.5 @md:py-0">
                <dt className="text-sm text-muted-foreground">
                  {item.href ? <Link href={item.href} className="underline decoration-dotted underline-offset-4 hover:text-foreground">{item.label}</Link> : item.label}
                </dt>
                <dd className="text-right @md:text-left">
                  <span className={cn("font-mono text-base font-semibold tabular-nums", TONES[item.tone ?? "default"])}>{item.value}</span>
                  {item.hint ? <span className="block text-xs text-muted-foreground">{item.hint}</span> : null}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
      {children}
    </Card>
  );
}
