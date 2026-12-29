import { Building2, HandCoins, HardHat, Landmark, PiggyBank, Plug, Printer, Receipt, Users, Wallet, Zap, type LucideIcon } from "lucide-react";

// The app's "new task" list: the computer's "+ New task" button and the phone's "+" sheet both
// show exactly this, so a task added here appears on both. Pages to look at belong in the menu
// (nav-menu.ts); this list is only for starting a job. Most used first.
// `label` is a key in the "Nav" messages.
// `adminOnly` jobs are refused by the server for a manager, so they are not offered to one.
// `opens` names a window that opens in place instead of going to `href` (kept as a fallback).
export type QuickAction = { href: string; label: string; icon: LucideIcon; tone: string; opens?: "takeMoney"; adminOnly?: true };

// Grey icons, except taking rent: the most used task, in the colour the app uses for money received.
const PLAIN = "bg-muted text-foreground";
const MONEY_IN = "bg-success/12 text-success";

const ALL: QuickAction[] = [
  { href: "/rent", opens: "takeMoney", label: "quickTakeRent", icon: Wallet, tone: MONEY_IN },
  { href: "/tenants?add=tenant", label: "quickNewTenant", icon: Users, tone: PLAIN },
  { href: "/utility-bills?add=bill", label: "quickUtilityBill", icon: Zap, tone: PLAIN },
  { href: "/transactions/vouchers?add=expense", label: "quickExpense", icon: Receipt, tone: PLAIN },
  { href: "/utility-bills/office?add=1", label: "quickOfficeBill", icon: Plug, tone: PLAIN },
  { href: "/money?move=bank", label: "quickBankDeposit", icon: PiggyBank, tone: PLAIN },
  { href: "/market-owner-rent", label: "quickMarketOwnerRent", icon: Landmark, tone: PLAIN },
  { href: "/transactions?add=withdrawal", label: "quickOwnerWithdrawal", icon: HandCoins, tone: PLAIN, adminOnly: true },
  { href: "/rent/ready-bills", label: "quickPrintBills", icon: Printer, tone: PLAIN },
  { href: "/employees?add=employee", label: "quickNewEmployee", icon: HardHat, tone: PLAIN },
  { href: "/properties/new", label: "quickNewProperty", icon: Building2, tone: PLAIN },
];

export function quickActions(admin: boolean): QuickAction[] {
  return admin ? ALL : ALL.filter((action) => !action.adminOnly);
}
