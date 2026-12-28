"use server";

import { dhakaISO, dhakaMonthKey, dhakaNow, dhakaToday } from "@/lib/dhaka-time";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { assertAmounts, isPastOrTodayDate } from "@/lib/money-input";
import { isRentPaymentSettled } from "@/lib/payment-progress";
import { redirect } from "@/i18n/navigation";

import { requireCurrentUser } from "@/lib/auth/session";
function str(formData: FormData, key: string) {
  const v = formData.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

export async function updateEmployeeStatus(formData: FormData) {
  await requireCurrentUser();
  const locale = await getLocale();
  const employeeId = formData.get("employeeId") as string;
  const propertyId = str(formData, "propertyId"); // null for company staff — fine, only used for the returnTo fallback
  const status = formData.get("status") === "INACTIVE" ? "INACTIVE" : "ACTIVE";
  if (!employeeId) throw new Error("Missing employee id");

  // updateMany (not update) so an id that's already changed/gone by the time
  // of submission (e.g. a stale dialog) is a silent no-op instead of throwing.
  await prisma.employee.updateMany({
    where: { id: employeeId, status: { in: ["ACTIVE", "INACTIVE"] } },
    data: { status },
  });

  const returnTo = str(formData, "returnTo") ?? (propertyId ? `/properties/${propertyId}` : "/employees");
  revalidatePath(returnTo);
  redirect({ href: returnTo, locale });
}

export async function terminateEmployee(formData: FormData) {
  await requireCurrentUser();
  const locale = await getLocale();
  const employeeId = formData.get("employeeId") as string;
  const propertyId = str(formData, "propertyId");
  if (!employeeId) throw new Error("Missing employee id");

  // Salary is owed up to the month of the last working day.
  const lastDay = str(formData, "lastDay");
  if (lastDay) {
    if (!isPastOrTodayDate(lastDay)) throw new Error("Invalid last working day");
    const employee = await prisma.employee.findUnique({ where: { id: employeeId }, select: { joinedAt: true } });
    if (!employee || lastDay < dhakaISO(employee.joinedAt)) throw new Error("Invalid last working day");
  }

  await prisma.employee.updateMany({
    where: { id: employeeId, status: { in: ["ACTIVE", "INACTIVE"] } },
    data: { status: "TERMINATED", terminatedAt: lastDay ? new Date(lastDay) : dhakaToday() },
  });

  const returnTo = str(formData, "returnTo") ?? (propertyId ? `/properties/${propertyId}` : "/employees");
  revalidatePath(returnTo);
  redirect({ href: returnTo, locale });
}

// Creates a new employee — either assigned to one property (Employee has no
// unit-level relation, staff belong to a property as a whole, not a unit) or,
// when no propertyId is submitted, as company-level staff (manager, office
// receptionist, admin) not tied to any single property.
export async function createEmployee(formData: FormData) {
  await requireCurrentUser();
  const locale = await getLocale();
  const propertyId = str(formData, "propertyId");

  const name = str(formData, "name");
  const role = str(formData, "role");
  const salaryAmount = str(formData, "salaryAmount");
  if (!name || !role || !salaryAmount) throw new Error("Missing required employee fields");
  assertAmounts(salaryAmount);

  const contactInfo = str(formData, "contactInfo");
  const nidNumber = str(formData, "nidNumber");
  const notes = str(formData, "notes");
  const joinedAtStr = str(formData, "joinedAt");

  await prisma.employee.create({
    data: {
      propertyId,
      name,
      role,
      contactInfo,
      nidNumber,
      notes,
      salaryAmount,
      joinedAt: joinedAtStr ? new Date(joinedAtStr) : undefined,
    },
  });

  const returnTo = str(formData, "returnTo") ?? "/employees";
  revalidatePath(returnTo);
  redirect({ href: returnTo, locale });
}

// Direct update (not updateMany) — matches updateTenantLease/updateProperty's
// precedent for user-initiated edits, including reassigning the employee to
// a different property altogether, or to/from company staff ("stuff assign"
// from the profile/edit UI) — an empty propertyId means company staff.
export async function updateEmployee(formData: FormData) {
  await requireCurrentUser();
  const locale = await getLocale();
  const employeeId = formData.get("employeeId") as string;
  if (!employeeId) throw new Error("Missing employee id");
  const propertyId = str(formData, "propertyId");

  const name = str(formData, "name");
  const role = str(formData, "role");
  const salaryAmount = str(formData, "salaryAmount");
  if (!name || !role || !salaryAmount) throw new Error("Missing required employee fields");
  assertAmounts(salaryAmount);

  const contactInfo = str(formData, "contactInfo");
  const nidNumber = str(formData, "nidNumber");
  const notes = str(formData, "notes");

  await prisma.$transaction(async (tx) => {
    const employee = await tx.employee.update({
      where: { id: employeeId },
      data: {
        propertyId,
        name,
        role,
        contactInfo,
        nidNumber,
        notes,
        salaryAmount,
      },
      select: { salaryAmount: true },
    });
    // A month paid ahead has not begun, so it follows the new salary. Months already begun keep theirs.
    const ahead = await tx.payrollRecord.findMany({
      where: { employeeId, month: { gt: dhakaMonthKey(dhakaNow()) } },
      select: { id: true, amountPaid: true },
    });
    for (const record of ahead) {
      const paid = Number(record.amountPaid);
      await tx.payrollRecord.update({
        where: { id: record.id },
        data: {
          dueAmount: employee.salaryAmount,
          status: isRentPaymentSettled(Number(employee.salaryAmount), paid) ? "PAID" : paid > 0 ? "PARTIAL" : "PENDING",
        },
      });
    }
  }, { isolationLevel: "Serializable" });

  const returnTo = str(formData, "returnTo") ?? `/employees/${employeeId}`;
  revalidatePath(returnTo);
  redirect({ href: returnTo, locale });
}
