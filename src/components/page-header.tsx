import type { ReactNode } from "react";

// Title and the month picker share the first line on every screen; the buttons follow, on their
// own line on a phone and beside the picker on a computer.
export function PageHeader({ title, subtitle, month, actions }: {
  title: string;
  subtitle?: string;
  month?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start gap-3">
      <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
      </div>
      {month ? <div className="shrink-0">{month}</div> : null}
      {actions ? <div className="flex flex-wrap items-center gap-2 *:h-9 max-lg:w-full">{actions}</div> : null}
    </div>
  );
}
