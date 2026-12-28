import { ReportMonthSelect } from "@/components/properties/report-month-select";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { getTranslations } from "next-intl/server";
import { FileText } from "lucide-react";
import { getAllStaffData } from "@/lib/employees-data";
import { StaffTable } from "@/components/properties/staff-table";
import { MobileStaffList } from "@/components/mobile/mobile-staff-list";
import { AddEmployeeDialogGlobal } from "@/components/properties/add-employee-dialog-global";
import { PayEveryoneDialog } from "@/components/properties/pay-everyone-dialog";
import { PageHeader } from "@/components/page-header";
import { SummaryCard } from "@/components/summary-card";
import { formatTaka } from "@/lib/format";

export default async function EmployeesPage({ searchParams }: { searchParams: Promise<{ month?: string; add?: string }> }) {
  const { month, add } = await searchParams;
  const openAddForm = add === "employee";
  const t = await getTranslations("Properties");
  const {
    staff,
    totalActiveStaff,
    selectedMonth,
    availableMonths,
    totalOverduePayroll,
    totalMonthlyPayroll,
    paidThisMonth,
    totalPastDuePayroll,
    payrollSettledRate,
    properties,
  } = await getAllStaffData(month);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6">
      <PageHeader
        title={t("staff")}
        subtitle={t("staffPageSubtitle")}
        month={<ReportMonthSelect month={selectedMonth ?? "ALL"} months={availableMonths} basePath="/employees" allowAll />}
        actions={
          <>
            <PayEveryoneDialog key={selectedMonth ?? "ALL"} selectedMonth={selectedMonth ?? undefined}
              staff={staff.map(({ id, name, role, propertyName, status, owedMonths }) => ({ id, name, role, propertyName, status, owedMonths: owedMonths.map(({ month, gap }) => ({ month, gap })) }))} />
            <Button variant="outline" render={<Link href={`/employees/report${selectedMonth ? `?month=${selectedMonth}` : ""}`} />} nativeButton={false}><FileText className="size-4" />{t("reportShort")}</Button>
            <AddEmployeeDialogGlobal
              key={String(openAddForm)}
              properties={properties}
              dismissTo={openAddForm ? "/employees" : undefined}
            />
          </>
        }
      />

      <SummaryCard
        label={t(selectedMonth ? "salaryReportOutstanding" : "overduePayroll")}
        value={formatTaka(selectedMonth ? totalOverduePayroll : totalPastDuePayroll)}
        tone={totalPastDuePayroll > 0 ? "destructive" : "default"}
        progress={totalActiveStaff > 0 ? { pct: payrollSettledRate, label: t("payrollSettledRate") } : undefined}
        note={totalActiveStaff > 0 ? t("salarySettled", { rate: payrollSettledRate }) : undefined}
        items={[
          { label: t("monthlyPayroll"), value: formatTaka(totalMonthlyPayroll) },
          { label: t(selectedMonth ? "invoiceSalaryPaidLabel" : "payrollPaidThisMonth"), value: formatTaka(paidThisMonth), tone: "success" },
          { label: t(selectedMonth ? "periodStaffCount" : "activeStaffCount"), value: String(totalActiveStaff) },
        ]}
      />

      <MobileStaffList key={selectedMonth ?? "ALL"} staff={staff} selectedMonth={selectedMonth ?? undefined} />
      <div className="hidden md:block">
        <StaffTable key={selectedMonth ?? "ALL"} selectedMonth={selectedMonth ?? undefined} staff={staff} payrollCost={totalMonthlyPayroll} showPropertyColumn />
      </div>
    </div>
  );
}
