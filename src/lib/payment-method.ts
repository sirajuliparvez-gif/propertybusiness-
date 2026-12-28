const PAYMENT_METHOD_LABEL_KEYS: Record<string, string> = {
  CASH: "paymentMethodCash",
  BKASH: "paymentMethodBkash",
  NAGAD: "paymentMethodNagad",
  BANK: "paymentMethodBank",
  BANK_CHECK: "paymentMethodBankCheck",
  OTHER: "paymentMethodOther",
};

// Several ways of paying for one thing, kept as "BANK+CASH" and read out as "Bank + Cash".
export function joinMethods(methods: (string | null)[]) {
  return [...new Set(methods.filter((method) => method != null))].join("+") || null;
}

export function paymentMethodLabel(t: (key: string) => string, method: string | null | undefined) {
  if (!method) return t("noPaymentRecord");
  return method.split("+").map((part) => t(PAYMENT_METHOD_LABEL_KEYS[part] ?? "paymentMethodOther")).join(" + ");
}
