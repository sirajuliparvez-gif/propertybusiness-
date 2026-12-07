"use client";

import { useEffect, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Search, Building2, Users, HardHat, ReceiptText } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { searchAction } from "@/lib/actions";
import { QUICK_ACTIONS } from "@/lib/quick-actions";
import { navGroups, SETTINGS_NAV_ITEM } from "@/lib/nav-menu";
import { openTakeMoney } from "@/components/take-money-finder";
import { voucherNumber } from "@/lib/expense-voucher";
import { formatTaka } from "@/lib/format";

type Results = Awaited<ReturnType<typeof searchAction>>;
const NO_RESULTS: Results = { properties: [], tenants: [], employees: [], vouchers: [] };
// Every page in the menu, owner's report included (the page itself refuses anyone else).
const PAGES = [...navGroups({ owner: true }).flatMap((group) => group.items), SETTINGS_NAV_ITEM];

export function GlobalSearch() {
  const t = useTranslations("Dashboard");
  const nav = useTranslations("Nav");
  const props = useTranslations("Properties");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Results>(NO_RESULTS);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handle = setTimeout(() => {
      startTransition(async () => {
        setResults(await searchAction(query));
      });
    }, 200);
    return () => clearTimeout(handle);
  }, [query, open]);

  // Jobs and pages are matched here, by their names, without asking the server.
  const words = query.trim().toLowerCase();
  const tasks = QUICK_ACTIONS.filter((action) => !words || nav(action.label).toLowerCase().includes(words));
  const pages = words ? PAGES.filter((page) => nav(page.label).toLowerCase().includes(words)) : [];
  const hasResults = results.properties.length > 0 || results.tenants.length > 0 || results.employees.length > 0
    || results.vouchers.length > 0 || tasks.length > 0 || pages.length > 0;
  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-8 w-full max-w-72 items-center gap-2 rounded-md border bg-background px-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent"
      >
        <Search className="size-3.5 shrink-0" />
        <span className="hidden truncate sm:inline">{t("searchPlaceholder")}</span>
        <kbd className="ml-auto hidden shrink-0 items-center gap-0.5 rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px] sm:flex">
          ⌘K
        </kbd>
      </button>
      <CommandDialog
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          if (!v) setQuery("");
        }}
        title={t("search")}
        description={t("searchPlaceholder")}
        shouldFilter={false}
      >
        <CommandInput
          placeholder={t("searchPlaceholder")}
          value={query}
          onValueChange={setQuery}
        />
        <CommandList>
          {!isPending && query.length >= 2 && !hasResults ? (
            <CommandEmpty>{t("searchNoResults")}</CommandEmpty>
          ) : null}
          {tasks.length > 0 ? (
            <CommandGroup heading={nav("searchTasks")}>
              {tasks.map((action) => (
                <CommandItem key={action.href} value={`task-${action.href}`}
                  onSelect={() => { if (action.opens) { setOpen(false); openTakeMoney(); } else go(action.href); }}>
                  <action.icon className="size-4" />
                  <span className="truncate">{nav(action.label)}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {pages.length > 0 ? (
            <CommandGroup heading={nav("searchPages")}>
              {pages.map((page) => (
                <CommandItem key={page.href} value={`page-${page.href}`} onSelect={() => go(page.href)}>
                  <page.icon className="size-4" />
                  <span className="truncate">{nav(page.label)}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {results.properties.length > 0 ? (
            <CommandGroup heading={t("properties")}>
              {results.properties.map((p) => (
                <CommandItem
                  key={p.id}
                  value={`property-${p.id}`}
                  onSelect={() => go(`/properties/${p.id}`)}
                >
                  <Building2 className="size-4" />
                  <div className="min-w-0">
                    <p className="truncate">{p.name}</p>
                    {p.address ? (
                      <p className="truncate text-xs text-muted-foreground">{p.address}</p>
                    ) : null}
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {results.tenants.length > 0 ? (
            <CommandGroup heading={t("tenants")}>
              {results.tenants.map((tn) => (
                <CommandItem
                  key={tn.id}
                  value={`tenant-${tn.id}`}
                  onSelect={() => go(tn.leaseId ? `/tenants/${tn.leaseId}` : "/tenants")}
                >
                  <Users className="size-4" />
                  <div className="min-w-0">
                    <p className="truncate">{tn.name}{tn.leaseId && !tn.active ? ` · ${t("searchFormerTenant")}` : ""}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {[tn.propertyName, tn.unitLabel ? t("searchUnit", { unit: tn.unitLabel }) : null, tn.contactInfo].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {results.employees.length > 0 ? (
            <CommandGroup heading={nav("employees")}>
              {results.employees.map((employee) => (
                <CommandItem key={employee.id} value={`employee-${employee.id}`} onSelect={() => go(`/employees/${employee.id}`)}>
                  <HardHat className="size-4" />
                  <div className="min-w-0">
                    <p className="truncate">{employee.name}{employee.status !== "ACTIVE" ? ` · ${t("searchFormerTenant")}` : ""}</p>
                    <p className="truncate text-xs text-muted-foreground">{[employee.role, employee.propertyName].filter(Boolean).join(" · ")}</p>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {results.vouchers.length > 0 ? (
            <CommandGroup heading={nav("expenseVouchers")}>
              {results.vouchers.map((voucher) => (
                <CommandItem key={voucher.id} value={`voucher-${voucher.id}`} onSelect={() => go(`/transactions/vouchers/${voucher.id}`)}>
                  <ReceiptText className="size-4" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate"><span className="font-mono">{voucherNumber(props("expenseVoucherPrefix"), voucher.year, voucher.serial)}</span> · {voucher.payeeName ?? voucher.notes ?? ""}</p>
                    <p className="truncate text-xs text-muted-foreground">{formatTaka(voucher.amount, 2)}{voucher.payeeName && voucher.notes ? ` · ${voucher.notes}` : ""}</p>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
        </CommandList>
      </CommandDialog>
    </>
  );
}
