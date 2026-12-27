"use client";

import type { ReactNode } from "react";
import { useTranslations, useLocale } from "next-intl";
import {
  Wallet,
  Zap,
  AlertTriangle,
  Users2,
  DoorOpen,
  FileClock,
  BedDouble,
  FileWarning,
  CalendarClock,
  CircleCheck,
  ListChecks,
  ChevronRight,
  Bell,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Link } from "@/i18n/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TakeMoneyButton } from "@/components/properties/rent-bill-row-actions";
import { RecordPayrollPaymentDialog } from "@/components/properties/record-payroll-payment-dialog";
import { PayUtilityBillButton } from "@/components/properties/utility-bills-table";
import { formatDate, formatTaka, monthLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ActionRequiredData } from "@/lib/dashboard-data";
import type { RentTaken } from "@/lib/rent-paid-through";

function EmptyState({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center gap-2 py-10 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-success/10 text-success">
        <CircleCheck className="size-5" />
      </span>
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
}

function Row({
  title,
  subtitle,
  right,
  rightNote,
  badge,
  renderAction,
  href,
  action,
}: {
  title: string;
  subtitle: string;
  right?: string;
  // A short line under the amount.
  rightNote?: string;
  badge?: { label: string; tone: "destructive" | "warning" };
  // The whole row opens a payment form.
  renderAction?: (content: ReactNode) => ReactNode;
  // The whole row opens this page (a tenant's own page); `action` sits beside it.
  href?: string;
  action?: ReactNode;
}) {
  const content = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium break-words">{title}</span>
        <span className="block text-xs break-words text-muted-foreground">{subtitle}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        {right ? (
          <span className="text-right">
            <span className="block font-mono text-sm font-semibold tabular-nums">{right}</span>
            {rightNote ? <span className="block text-xs text-muted-foreground">{rightNote}</span> : null}
          </span>
        ) : null}
        {badge ? (
          <Badge
            className={
              badge.tone === "destructive"
                ? "bg-destructive/15 text-destructive border-transparent"
                : "bg-warning/15 text-warning border-transparent"
            }
          >
            {badge.label}
          </Badge>
        ) : null}
        {renderAction || href ? <ChevronRight aria-hidden className={cn("size-4 shrink-0 text-muted-foreground", action ? "max-sm:hidden" : undefined)} /> : null}
      </span>
    </>
  );
  if (href) {
    return (
      // A long button ("Confirm rent received") drops to its own line on a phone instead of crushing the name.
      <li className="-mx-2 flex flex-wrap items-center justify-end gap-x-2 max-sm:pb-1">
        <Link href={href} className="flex min-w-56 flex-1 items-center gap-3 rounded-md px-2 py-2.5 transition-colors hover:bg-muted/60">
          {content}
        </Link>
        {action}
      </li>
    );
  }
  return (
    <li className={renderAction ? "-mx-2 [&>button]:rounded-md [&>button]:px-2 [&>button]:hover:bg-muted/60" : "flex items-center gap-3 py-2.5"}>
      {renderAction ? renderAction(content) : content}
    </li>
  );
}


type PaymentTab = "rentDue" | "utilityDue" | "payrollDue";

export function ActionRequired({ data, month, initialTab, rentAsk }: {
  data: ActionRequiredData;
  month: string;
  initialTab?: string;
  // For this month's rent rows: how far each lease has paid and the rent taken this month, so the
  // money button asks before taking a second month's rent (see TakeMoneyButton).
  rentAsk?: { paidThrough: Record<string, string>; rentTakenThisMonth: Record<string, RentTaken[]> };
}) {
  const t = useTranslations("Dashboard");
  const locale = useLocale();
  const tp = useTranslations("Properties");
  const returnTo = (tab: PaymentTab) => `/?month=${month}&dues=${tab}#action-required`;
  const utilityNames = {
    GAS: tp("utilityTypeGas"),
    ELECTRICITY: tp("utilityTypeElectricity"),
    WATER: tp("utilityTypeWater"),
    WASTE: tp("utilityTypeWaste"),
    SECURITY: tp("utilityTypeSecurity"), SERVICE_TAX: tp("utilityTypeServiceTax"),
    OTHER: tp("utilityTypeOther"),
  };

  const tabs = [
    {
      key: "rentDue",
      label: t("rentDue"),
      icon: Wallet,
      count: data.counts.rentDue,
      render: () =>
        data.rentDue.length === 0 ? (
          <EmptyState label={t("noItems")} />
        ) : (
          <ul className="divide-y">
            {data.rentDue.map((r) => (
              <Row
                key={`${r.id}:${r.amount}`}
                title={r.tenantName}
                subtitle={`${r.unitLabel} · ${r.propertyName}`}
                right={formatTaka(r.amount)}
                rightNote={r.monthCount > 1 ? tp("monthsOverdueCount", { count: r.monthCount }) : monthLabel(r.month, locale)}
                href={`/tenants/${r.tenantLeaseId}`}
                action={r.amount > 0 ? (
                  <TakeMoneyButton
                    leaseId={r.tenantLeaseId}
                    month={r.month}
                    label={tp("rentBillReceive")}
                    paidThrough={rentAsk?.paidThrough[r.tenantLeaseId]}
                    rentTakenThisMonth={rentAsk?.rentTakenThisMonth[r.tenantLeaseId]}
                  />
                ) : undefined}
                badge={r.overdue ? undefined : { label: t("dueSoon"), tone: "warning" }}
              />
            ))}
          </ul>
        ),
    },
    {
      key: "utilityDue",
      label: t("utilityDueTab"),
      icon: Zap,
      count: data.counts.utilityDue,
      render: () =>
        data.utilityDue.length === 0 ? (
          <EmptyState label={t("noItems")} />
        ) : (
          <ul className="divide-y">
            {data.utilityDue.map((u) => (
              <Row
                key={`${u.id}:${u.amount}`}
                title={u.propertyName}
                subtitle={[utilityNames[u.type], u.tenantName, monthLabel(u.month, locale)].filter(Boolean).join(" · ")}
                right={formatTaka(u.amount)}
                renderAction={u.amount > 0 ? (content) => (
                  <PayUtilityBillButton
                    billId={u.id}
                    propertyId={u.propertyId}
                    type={u.type}
                    amount={u.billAmount}
                    paidAmount={u.paidAmount}
                    paidByCompany={u.paidByCompany}
                    billLabel={[u.propertyName, utilityNames[u.type], u.tenantName, monthLabel(u.month, locale)].filter(Boolean).join(" · ")}
                    returnTo={returnTo("utilityDue")}
                    variant="row"
                    rowContent={content}
                  />
                ) : undefined}
                badge={u.overdue ? undefined : { label: t("dueSoon"), tone: "warning" }}
              />
            ))}
          </ul>
        ),
    },
    {
      key: "downpaymentExhausted",
      label: t("downpaymentExhausted"),
      icon: AlertTriangle,
      count: data.downpaymentExhausted.length,
      render: () =>
        data.downpaymentExhausted.length === 0 ? (
          <EmptyState label={t("noItems")} />
        ) : (
          <ul className="divide-y">
            {data.downpaymentExhausted.map((d) => (
              <Row
                key={d.id}
                title={d.tenantName}
                subtitle={`${d.propertyName} · ${d.unitLabel}`}
                href={`/tenants/${d.id}`}
                right={formatTaka(d.balance)}
                badge={{ label: t("downpaymentExhausted"), tone: "warning" }}
              />
            ))}
          </ul>
        ),
    },
    {
      key: "payrollDue",
      label: t("payrollDue"),
      icon: Users2,
      count: data.counts.payrollDue,
      render: () =>
        data.payrollDue.length === 0 ? (
          <EmptyState label={t("noItems")} />
        ) : (
          <ul className="divide-y">
            {data.payrollDue.map((p) => (
              <Row
                key={`${p.id}:${p.amount}`}
                title={p.employeeName}
                subtitle={`${p.propertyName} · ${monthLabel(p.month, locale)}`}
                right={formatTaka(p.amount)}
                renderAction={p.amount > 0 ? (content) => (
                  <RecordPayrollPaymentDialog
                    propertyId={p.propertyId}
                    employeeId={p.employeeId}
                    employeeName={p.employeeName}
                    billingMonth={p.month}
                    defaultAmount={p.amount}
                    returnTo={returnTo("payrollDue")}
                    rowContent={content}
                  />
                ) : undefined}
                badge={p.overdue ? undefined : { label: t("dueSoon"), tone: "warning" }}
              />
            ))}
          </ul>
        ),
    },
  ];

  const selectedTab = tabs.find((tab) => tab.key === initialTab)?.key ?? "rentDue";

  return (
    <Card id="action-required">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="flex size-7 items-center justify-center rounded-lg bg-warning/12 text-warning">
            <ListChecks className="size-3.5" />
          </span>
          {t("actionRequired")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <Tabs key={selectedTab} defaultValue={selectedTab}>
          <div className="-mx-1 px-1 pb-1">
            <TabsList className="h-auto w-full flex-wrap justify-start gap-1 group-data-horizontal/tabs:h-auto bg-transparent p-0">
              {tabs.map((tab) => (
                <TabsTrigger
                  key={tab.key}
                  value={tab.key}
                  className="shrink-0 gap-1.5 whitespace-nowrap"
                >
                  <tab.icon className="size-3.5" />
                  {tab.label}
                  {tab.count > 0 ? (
                    <Badge className="ml-0.5 h-4 min-w-4 justify-center rounded-full border-transparent bg-destructive/15 px-1 text-xs text-destructive">
                      {tab.count}
                    </Badge>
                  ) : null}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {tabs.map((tab) => (
            <TabsContent key={tab.key} value={tab.key}>
              {tab.render()}
            </TabsContent>
          ))}
        </Tabs>
      </CardContent>
    </Card>
  );
}

// Things to keep in mind that are not money owed: shown folded, one line each, under the money.
export function Reminders({ data }: { data: ActionRequiredData }) {
  const t = useTranslations("Dashboard");
  const locale = useLocale();
  const items = [
  {
    key: "vacantUnits",
    label: t("vacantUnitsTab"),
    icon: DoorOpen,
    count: data.counts.vacantUnits,
    render: () =>
      data.vacantUnits.length === 0 ? (
        <EmptyState label={t("noItems")} />
      ) : (
        <ul className="divide-y">
          {data.vacantUnits.map((u) => (
            <Row key={u.id} href="/vacant-units" title={`${u.propertyName} · ${u.unitLabel}`} subtitle={u.unitTypeLabel} />
          ))}
        </ul>
      ),
  },
  {
    key: "agreementsExpiring",
    label: t("agreementsExpiring"),
    icon: FileClock,
    count: data.counts.agreementsExpiring,
    render: () =>
      data.agreementsExpiring.length === 0 ? (
        <EmptyState label={t("noItems")} />
      ) : (
        <ul className="divide-y">
          {data.agreementsExpiring.map((a) => (
            <Row
              key={a.id}
              title={a.propertyName}
              subtitle={formatDate(a.endDate, locale)}
              badge={{ label: t("dueSoon"), tone: "warning" }}
            />
          ))}
        </ul>
      ),
  },
  {
    key: "tenantLeaseExpiring",
    label: t("tenantLeaseExpiring"),
    icon: CalendarClock,
    count: data.counts.tenantLeaseExpiring,
    render: () =>
      data.tenantLeaseExpiring.length === 0 ? (
        <EmptyState label={t("noItems")} />
      ) : (
        <ul className="divide-y">
          {data.tenantLeaseExpiring.map((l) => (
            <Row
              key={l.id}
              href={`/tenants/${l.id}`}
              title={l.tenantName}
              subtitle={`${l.propertyName} · ${l.unitLabel}`}
              right={formatDate(l.endDate, locale)}
              badge={{ label: t("dueSoon"), tone: "warning" }}
            />
          ))}
        </ul>
      ),
  },
  {
    key: "missingDocuments",
    label: t("missingDocuments"),
    icon: FileWarning,
    count: data.counts.missingDocuments,
    render: () =>
      data.missingDocuments.length === 0 ? (
        <EmptyState label={t("noItems")} />
      ) : (
        <ul className="divide-y">
          {data.missingDocuments.map((m) => (
            <Row
              key={m.id}
              title={m.label}
              subtitle={t(m.reason)}
              badge={{ label: t("missingBadge"), tone: "warning" }}
            />
          ))}
        </ul>
      ),
  },
  {
    key: "guestStays",
    label: t("guestCheckInOut"),
    icon: BedDouble,
    count: data.guestCheckIns.length + data.guestCheckOuts.length,
    render: () =>
      data.guestCheckIns.length === 0 && data.guestCheckOuts.length === 0 ? (
        <EmptyState label={t("noItems")} />
      ) : (
        <ul className="divide-y">
          {data.guestCheckIns.map((g) => (
            <Row
              key={`in-${g.id}`}
              title={g.guestName}
              subtitle={`${g.propertyName} · ${g.unitLabel}`}
              badge={{ label: t("checkIn"), tone: "warning" }}
            />
          ))}
          {data.guestCheckOuts.map((g) => (
            <Row
              key={`out-${g.id}`}
              title={g.guestName}
              subtitle={`${g.propertyName} · ${g.unitLabel}`}
              badge={{ label: t("checkOut"), tone: "warning" }}
            />
          ))}
        </ul>
      ),
  },
  ].filter((item) => item.count > 0);
  if (!items.length) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <Bell className="size-3.5" />
          </span>
          {t("remindersTitle")}
        </CardTitle>
      </CardHeader>
      <CardContent className="divide-y">
        {items.map((item) => (
          <details key={item.key} className="group py-1">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
              <item.icon className="size-4 text-muted-foreground" />
              <span className="flex-1">{item.label}</span>
              <Badge className="border-transparent bg-muted text-muted-foreground">{item.count}</Badge>
              <ChevronRight aria-hidden className="size-4 text-muted-foreground transition-transform group-open:rotate-90" />
            </summary>
            <div className="pb-2 ps-6">{item.render()}</div>
          </details>
        ))}
      </CardContent>
    </Card>
  );
}
