import { Banknote, Landmark, Smartphone, Wallet } from "lucide-react";
import type { MoneyPlace } from "@/lib/money-places";

// Name (a key in the "Properties" messages) and picture of each place money sits in.
export const PLACE_LABELS: Record<MoneyPlace, string> = {
  CASH: "paymentMethodCash", BKASH: "paymentMethodBkash", NAGAD: "paymentMethodNagad", BANK: "moneyPlaceBank",
};
export const PLACE_ICONS = { CASH: Banknote, BKASH: Smartphone, NAGAD: Wallet, BANK: Landmark } as const;
