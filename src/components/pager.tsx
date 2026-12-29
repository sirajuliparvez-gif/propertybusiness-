"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

const PAGE_SIZE = 20;
// For lists read shop by shop: most markets still fit on one page.
export const LONG_PAGE = 50;

// One page of a long list. A new `resetKey` (the filters in use) starts again from the first page.
export function usePage<T>(rows: T[], resetKey: string, size = PAGE_SIZE) {
  const [state, setState] = useState({ key: resetKey, page: 0 });
  const last = Math.max(0, Math.ceil(rows.length / size) - 1);
  const page = state.key === resetKey ? Math.min(state.page, last) : 0;
  const start = page * size;
  return {
    visible: rows.slice(start, start + size),
    pager: { page, last, from: start + 1, to: Math.min(start + size, rows.length), total: rows.length, onPage: (next: number) => setState({ key: resetKey, page: next }) },
  };
}

export function Pager({ page, last, from, to, total, onPage }: ReturnType<typeof usePage>["pager"]) {
  const t = useTranslations("Properties");
  if (last === 0) return null;

  // The next page is read from its top, so bring the list back into view.
  const go = (next: number, button: HTMLElement) => {
    onPage(next);
    button.closest("[data-paged]")?.scrollIntoView({ block: "start" });
  };

  return (
    <div className="flex items-center justify-between gap-2">
      <Button type="button" variant="outline" size="sm" className="max-md:h-10" disabled={page === 0} onClick={(e) => go(page - 1, e.currentTarget)}>
        <ChevronLeft className="size-4" />{t("pagePrev")}
      </Button>
      <p className="text-xs text-muted-foreground tabular-nums">{t("pageRange", { from: String(from), to: String(to), total: String(total) })}</p>
      <Button type="button" variant="outline" size="sm" className="max-md:h-10" disabled={page === last} onClick={(e) => go(page + 1, e.currentTarget)}>
        {t("pageNext")}<ChevronRight className="size-4" />
      </Button>
    </div>
  );
}
