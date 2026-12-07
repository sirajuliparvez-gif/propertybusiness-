"use client";

import { useMemo, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { ArrowUpRight, ArrowDownRight, Printer, SquareArrowOutUpRight } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatTaka, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Pager, usePage } from "@/components/pager";
import type { AllTransactionsData } from "@/lib/transactions-data";
import { EditTransactionDialog } from "@/components/properties/edit-transaction-dialog";
import { DeleteTransactionButton } from "@/components/properties/delete-transaction-button";
import { ReversePaymentButton } from "@/components/properties/reverse-payment-button";

type Direction = "ALL" | "INCOMING" | "OUTGOING";

const TYPE_LABEL_KEYS: Record<string, string> = {
  RENT_RECEIVED_FROM_TENANT: "transactionTypeRentReceived",
  RENT_PAID_TO_OWNER: "transactionTypeRentPaidToOwner",
  DOWNPAYMENT_PAID_TO_OWNER: "transactionTypeDownpaymentPaidToOwner",
  DOWNPAYMENT_RECEIVED_FROM_TENANT: "transactionTypeDownpaymentReceivedFromTenant",
  DOWNPAYMENT_REFUND_TO_TENANT: "transactionTypeDownpaymentRefundToTenant",
  DOWNPAYMENT_REFUND_FROM_OWNER: "transactionTypeDownpaymentRefundFromOwner",
  UTILITY_REIMBURSEMENT_FROM_TENANT: "transactionTypeUtilityReimbursement",
  UTILITY_PROFIT_FROM_TENANT: "transactionTypeUtilityProfit",
  SERVICE_CHARGE_RECEIVED_FROM_TENANT: "transactionTypeServiceCharge",
  GUEST_STAY_PAYMENT_RECEIVED: "transactionTypeGuestStayPayment",
  GUEST_DEPOSIT_REFUND: "transactionTypeGuestDepositRefund",
  GUEST_DEPOSIT_RECEIVED: "transactionTypeGuestDepositReceived",
  PAYROLL_EXPENSE: "transactionTypePayrollExpense",
  UTILITY_EXPENSE: "transactionTypeUtilityExpense",
  MAINTENANCE_EXPENSE: "expenseTypeMaintenance",
  OTHER: "expenseTypeOther",
  OWNER_WITHDRAWAL: "transactionTypeOwnerWithdrawal",
};

export function MobileTransactionsList({
  transactions,
  canReverse = false,
}: {
  transactions: AllTransactionsData["transactions"];
  canReverse?: boolean;
}) {
  const t = useTranslations("Properties");
  const locale = useLocale();
  const [direction, setDirection] = useState<Direction>("ALL");

  const filtered = useMemo(
    () => (direction === "ALL" ? transactions : transactions.filter((tx) => tx.direction === direction)),
    [transactions, direction]
  );
  const { visible, pager } = usePage(filtered, direction);

  if (transactions.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground md:hidden">{t("noTransactions")}</p>;
  }

  const directions: { key: Direction; label: string }[] = [
    { key: "ALL", label: t("filterAll") },
    { key: "INCOMING", label: t("directionIncoming") },
    { key: "OUTGOING", label: t("directionOutgoing") },
  ];

  return (
    <div data-paged className="flex scroll-mt-20 flex-col gap-3 md:hidden">
      <div className="flex flex-wrap gap-1.5">
        {directions.map((d) => (
          <button
            key={d.key}
            type="button"
            onClick={() => setDirection(d.key)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium transition-colors max-md:px-3.5 max-md:py-2",
              direction === d.key
                ? "border-primary bg-primary/10 text-primary"
                : "border-input text-muted-foreground hover:bg-muted"
            )}
          >
            {d.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("noTransactions")}</p>
      ) : (
        <Card className="overflow-hidden p-0">
          <ul className="divide-y">
            {visible.map((tx) => (
              <li key={tx.id} className="flex items-center gap-3 px-4 py-3">
                <span
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-full",
                    tx.direction === "INCOMING" ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"
                  )}
                >
                  {tx.direction === "INCOMING" ? (
                    <ArrowUpRight className="size-4" />
                  ) : (
                    <ArrowDownRight className="size-4" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {t(tx.isServiceTax ? "utilityTypeServiceTax" : TYPE_LABEL_KEYS[tx.type] ?? tx.type)}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {tx.propertyId ? (
                      <Link href={`/properties/${tx.propertyId}`} className="hover:underline">
                        {tx.propertyName}
                      </Link>
                    ) : (
                      tx.propertyName
                    )}
                    {" · "}
                    {formatDate(tx.date, locale)}
                    {tx.notes ? ` · ${tx.notes}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={cn(
                      "font-mono text-sm font-semibold tabular-nums",
                      !tx.isProfitAffecting
                        ? "text-muted-foreground"
                        : tx.direction === "INCOMING"
                          ? "text-success"
                          : "text-destructive"
                    )}
                  >
                    {tx.direction === "INCOMING" ? "+" : "−"}
                    {formatTaka(tx.amount)}
                  </span>
                  {canReverse && tx.reversal ? <ReversePaymentButton transactionId={tx.id} kind={tx.reversal} compact /> : null}
                  {tx.canEditDirectly ? (
                    <>
                      {tx.voucherHref ? (
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={t("expenseVoucherButton")}
                          title={t("expenseVoucherButton")} render={<Link href={tx.voucherHref} />} nativeButton={false}>
                          <Printer className="size-3.5" />
                        </Button>
                      ) : null}
                      <EditTransactionDialog transaction={tx} compact />
                      <DeleteTransactionButton transactionId={tx.id} />
                    </>
                  ) : tx.sourceHref ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("linkedTransactionLabel")}
                      title={t("linkedTransactionEditHint")}
                      render={<Link href={tx.sourceHref} />}
                      nativeButton={false}
                    >
                      <SquareArrowOutUpRight className="size-3.5" />
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Pager {...pager} />
    </div>
  );
}
