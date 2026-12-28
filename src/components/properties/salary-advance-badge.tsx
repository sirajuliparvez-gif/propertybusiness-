import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { formatTaka } from "@/lib/format";
import { cn } from "@/lib/utils";

// Salary paid ahead: a plain note while they work here, money to get back once they have left.
export function SalaryAdvanceBadge({ amount, left }: { amount: number; left: boolean }) {
  const t = useTranslations("Properties");
  if (amount <= 0) return null;
  return (
    <Badge className={cn("mt-0.5 w-fit border-transparent", left ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary")}>
      {t(left ? "salaryAdvanceReturnBadge" : "salaryAdvanceTaken", { amount: formatTaka(amount) })}
    </Badge>
  );
}
