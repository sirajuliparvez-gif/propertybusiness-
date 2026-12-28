import {
  Building2,
  LayoutDashboard,
  Users,
  Wallet,
  Zap,
  DoorOpen,
  BedDouble,
  HardHat,
  ArrowLeftRight,
  BarChart3,
  Settings,
  FileSpreadsheet,
  HandCoins,
  Landmark,
  ReceiptText,
  Crown,
  PiggyBank,
  type LucideIcon,
} from "lucide-react";

// The app's one menu of pages (jobs to start are in quick-actions.ts). The computer's sidebar and the phone's Menu page are both drawn from this
// list, so a page added or moved here shows up in the same place on both.
// `label` and group `label` are keys in the "Nav" messages.
// Work waiting, shown as a number beside three items only, so the numbers stay worth noticing.
// `rentDue` is how many the arrears page lists; the other two are the dashboard's own counts.
export type NavCountKey = "rentDue" | "utilityDue" | "vacantUnits";
export type NavCounts = Record<NavCountKey, number>;
export type NavItem = { href: string; label: string; icon: LucideIcon; prefetch?: boolean; count?: NavCountKey };
export type NavGroup = { label?: string; items: NavItem[] };

export function navGroups({ owner }: { owner: boolean }): NavGroup[] {
  return [
    { items: [{ href: "/", label: "dashboard", icon: LayoutDashboard }] },
    {
      label: "sidebarMonthly",
      items: [
        { href: "/rent", label: "rent", icon: Wallet },
        // Counts unpaid bills of every month, as this page does; the arrears page leaves out the current month.
        { href: "/utility-bills", label: "utilityBills", icon: Zap, count: "utilityDue" },
        { href: "/market-owner-rent", label: "marketOwnerRent", icon: Landmark },
        { href: "/transactions", label: "transactions", icon: ArrowLeftRight },
        { href: "/money", label: "money", icon: PiggyBank },
        { href: "/transactions/vouchers", label: "expenseVouchers", icon: ReceiptText },
      ],
    },
    {
      label: "sidebarArrears",
      items: [
        { href: "/rent/arrears", label: "rentArrears", icon: HandCoins, prefetch: false, count: "rentDue" },
        { href: "/utility-bills/arrears", label: "utilityArrears", icon: Zap, prefetch: false },
      ],
    },
    {
      label: "sidebarManagement",
      items: [
        { href: "/tenants", label: "tenants", icon: Users },
        { href: "/properties", label: "properties", icon: Building2 },
        { href: "/vacant-units", label: "vacantUnits", icon: DoorOpen, count: "vacantUnits" },
        { href: "/employees", label: "employees", icon: HardHat },
        { href: "/guest-stays", label: "guestStays", icon: BedDouble },
      ],
    },
    {
      label: "sidebarReports",
      items: [
        { href: "/reports", label: "reports", icon: BarChart3 },
        ...(owner ? [{ href: "/owner-report", label: "ownerReport", icon: Crown }] : []),
        { href: "/import-export", label: "importExport", icon: FileSpreadsheet },
      ],
    },
  ];
}

// Kept apart: the sidebar shows it at the very bottom, the phone menu as the last row.
export const SETTINGS_NAV_ITEM: NavItem = { href: "/settings", label: "settings", icon: Settings };
