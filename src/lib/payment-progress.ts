// Taka amounts are added and compared as whole paisa: with plain decimals 3385.99 + 577.99 is a hair
// short of 3963.98, and the bill would stay "part paid" for ever.
const toPaisa = (value: number) => Math.round(value * 100);

export function remainingAmount(due: number, paid: number) {
  return Math.max(0, toPaisa(due) - toPaisa(paid)) / 100;
}

export function applyRentInstallment({
  dueAmount,
  alreadyPaid,
  paymentAmount,
  adjustedFromDownpayment = false,
}: {
  dueAmount: number;
  alreadyPaid: number;
  paymentAmount: number;
  adjustedFromDownpayment?: boolean;
}) {
  if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
    throw new Error("Payment amount must be greater than zero");
  }
  const remaining = remainingAmount(dueAmount, alreadyPaid);
  if (toPaisa(paymentAmount) > toPaisa(remaining)) {
    throw new Error("Payment amount exceeds remaining rent");
  }
  const totalPaid = (toPaisa(alreadyPaid) + toPaisa(paymentAmount)) / 100;
  const status =
    toPaisa(totalPaid) >= toPaisa(dueAmount)
      ? adjustedFromDownpayment
        ? ("ADJUSTED_FROM_DOWNPAYMENT" as const)
        : ("PAID" as const)
      : ("PARTIAL" as const);

  return { totalPaid, status };
}

export function isRentPaymentSettled(dueAmount: number, paidAmount: number) {
  return toPaisa(paidAmount) >= toPaisa(dueAmount);
}

export function applyUtilityBillInstallment({
  totalAmount,
  alreadyPaid,
  tenantPaymentAmount,
  companyCoversRest,
}: {
  totalAmount: number;
  alreadyPaid: number;
  tenantPaymentAmount: number;
  companyCoversRest: boolean;
}) {
  const total = toPaisa(totalAmount);
  const paid = toPaisa(alreadyPaid);
  const remaining = Math.max(0, total - paid);
  const tenant = Math.max(0, toPaisa(tenantPaymentAmount));
  const billPortion = Math.min(tenant, remaining);
  const profitAmount = Math.max(0, tenant - remaining);
  const companyAmount = companyCoversRest ? remaining - billPortion : 0;
  const newPaidAmount = paid + billPortion + companyAmount;
  const status = newPaidAmount >= total ? ("PAID" as const) : ("PARTIAL" as const);

  return {
    billPortion: billPortion / 100,
    profitAmount: profitAmount / 100,
    companyAmount: companyAmount / 100,
    newPaidAmount: newPaidAmount / 100,
    status,
  };
}

// Share of months paid in full by their last day. Months that are neither paid in full nor past
// that day yet are not judged. Days are compared as Bangladesh calendar days.
export function onTimeSummary(
  months: { status: string; pastDue: boolean; paidAt: Date | null; dueDate: Date }[],
  dayOf: (date: Date) => string,
) {
  const inFull = (status: string) => status === "PAID" || status === "ADJUSTED_FROM_DOWNPAYMENT";
  const judged = months.filter((month) => inFull(month.status) || month.pastDue);
  const onTime = judged.filter((month) => inFull(month.status) && month.paidAt && dayOf(month.paidAt) <= dayOf(month.dueDate)).length;
  return { judged: judged.length, rate: judged.length ? Math.round((onTime / judged.length) * 100) : null };
}
