"use client";

import { useMemo, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Printer, Search } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { LONG_PAGE, Pager, usePage } from "@/components/pager";
import { Badge } from "@/components/ui/badge";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { InitialAvatar } from "@/components/properties/initial-avatar";
import { StatusPill, isRentSettled, rentPillStatus } from "@/components/properties/status-pill";
import { formatTaka, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PropertyDetail } from "@/lib/properties-data";

type Filter = "current" | "paid" | "overdue" | "former";

export function MobileTenantsList({ tenants, directory = false }: { tenants: PropertyDetail["tenants"]; directory?: boolean }) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const [filter, setFilter] = useState<Filter>("current");
  const [query, setQuery] = useState("");

  const rentStatusLabels = {
    PAID: t("paid"),
    PARTIAL: t("pending"),
    UNPAID: t("overdueStatus"),
    PENDING: t("dueInPeriod"),
    ADJUSTED_FROM_DOWNPAYMENT: t("paid"),
  };

  // Search first, then the tab, so the tab counts match what the search finds.
  const matching = useMemo(() => {
    const q = query.trim().normalize("NFC").toLowerCase();
    if (!q) return tenants;
    return tenants.filter((tn) =>
      `${tn.tenantName} ${tn.contactInfo ?? ""} ${tn.propertyName} ${tn.unitLabel}`.normalize("NFC").toLowerCase().includes(q)
    );
  }, [tenants, query]);
  const current = matching.filter((tn) => tn.leaseStatus === "ACTIVE");
  const former = matching.filter((tn) => tn.leaseStatus !== "ACTIVE");
  const filtered =
    filter === "paid"
      ? current.filter((tn) => isRentSettled(tn.rentStatus, tn.overdueAmount))
      : filter === "overdue"
        ? current.filter((tn) => tn.pastDueAmount > 0)
        : filter === "former"
          ? former
          : current;
  const { visible, pager } = usePage(filtered, [filter, query].join("|"), LONG_PAGE);

  const filters: { key: Filter; label: string }[] = [
    { key: "current", label: t("tabCurrent", { count: current.length }) },
    { key: "paid", label: t("filterPaid") },
    { key: "overdue", label: t("filterOverdue") },
    { key: "former", label: t("tabLeft", { count: former.length }) },
  ];

  if (tenants.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground md:hidden">{t("noTenants")}</p>;
  }

  return (
    <div data-paged className="scroll-mt-20 flex flex-col gap-3 md:hidden">
      <InputGroup>
        <InputGroupAddon>
          <Search className="size-4 opacity-50" />
        </InputGroupAddon>
        <InputGroupInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("rentSearchPlaceholder")}
        />
      </InputGroup>

      <div className="flex flex-wrap gap-1.5">
        {filters.filter(({ key }) => !directory || key === "current" || key === "former").map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium transition-colors max-md:px-3.5 max-md:py-2",
              filter === f.key
                ? "border-primary bg-primary/10 text-primary"
                : "border-input text-muted-foreground hover:bg-muted"
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("noTenants")}</p>
      ) : (
        <Card className="overflow-hidden p-0">
          <ul className="divide-y [&_[data-slot=button]]:min-h-9">
            {visible.map((tn) => {
              const isFormer = tn.leaseStatus !== "ACTIVE";
              return (
                <li key={tn.id} className="flex items-stretch">
                  <Link
                    href={`/tenants/${tn.id}`}
                    className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 transition-colors active:bg-muted/60"
                  >
                    <InitialAvatar name={tn.tenantName} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 text-sm font-medium break-words">{tn.tenantName}</p>
                        <p className="shrink-0 font-mono text-sm font-semibold tabular-nums">
                          {formatTaka(tn.monthlyRentAmount + tn.serviceChargeAmount)}
                        </p>
                      </div>
                      <p className="text-xs break-words text-muted-foreground">
                        {tn.propertyName} · {tn.unitLabel}
                        {isFormer && tn.leftOn ? ` · ${t("vacatedOn")}: ${formatDate(tn.leftOn, locale)}` : ""}
                      </p>
                      <div className="mt-1">
                        {isFormer ? (
                          <Badge className={cn("border-transparent", tn.formerDueAmount > 0 ? "bg-destructive/10 text-destructive" : "bg-success/15 text-success")}>
                            {tn.formerDueAmount > 0 ? t("leftDue", { amount: formatTaka(tn.formerDueAmount) }) : t("leftNoDue")}
                          </Badge>
                        ) : directory ? (
                          tn.pastDueAmount > 0 ? (
                            <Badge className="border-transparent bg-destructive/10 text-destructive">
                              {t("tenantDueNow", { amount: formatTaka(tn.pastDueAmount) })}
                              {tn.pastDueMonthsCount > 1 ? ` · ${t("monthsOverdueCount", { count: tn.pastDueMonthsCount })}` : ""}
                            </Badge>
                          ) : null
                        ) : (
                          <StatusPill status={rentPillStatus(tn.rentStatus, tn.rentPastDue)} labels={rentStatusLabels} />
                        )}
                      </div>
                    </div>
                  </Link>
                  {!directory ? <Link
                    href={`/tenants/${tn.id}/invoice`}
                    title={t("invoiceLabel")}
                    className="flex w-12 shrink-0 items-center justify-center border-l text-primary transition-colors active:bg-muted/60"
                  >
                    <Printer className="size-4" />
                    <span className="sr-only">{t("invoiceLabel")}</span>
                  </Link> : null}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      <Pager {...pager} />
    </div>
  );
}
