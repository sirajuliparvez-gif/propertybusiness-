"use client";

import { useState, type ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type PropertyTab = { value: string; label: string; count?: number; content: ReactNode };

// The parts of a market's page, one at a time. The open tab is kept in the address (?tab=) so a
// reload or a shared link opens the same part, without asking the server again.
export function PropertyTabs({ tabs, initialTab }: { tabs: PropertyTab[]; initialTab?: string }) {
  const [tab, setTab] = useState(tabs.some((item) => item.value === initialTab) ? initialTab! : tabs[0].value);

  function change(next: string) {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === tabs[0].value) url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  }

  return (
    <Tabs value={tab} onValueChange={(next) => change(String(next))} className="gap-4">
      <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto p-1 group-data-horizontal/tabs:h-auto">
        {tabs.map((item) => (
          <TabsTrigger key={item.value} value={item.value} className="h-9 flex-none px-3 text-sm">
            {item.label}
            {item.count != null ? (
              <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{item.count}</span>
            ) : null}
          </TabsTrigger>
        ))}
      </TabsList>
      {tabs.map((item) => (
        <TabsContent key={item.value} value={item.value} className="flex flex-col gap-4">
          {item.content}
        </TabsContent>
      ))}
    </Tabs>
  );
}
