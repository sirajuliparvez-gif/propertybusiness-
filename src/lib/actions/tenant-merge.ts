"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth/session";
import { auditSnapshot, recordAudit } from "@/lib/audit";
import { inSameMarket, mergedTenantFields, sortMergeChoices, type MergeChoice } from "@/lib/tenant-merge";

// The other tenant records in the same market the given one could be joined with, likeliest first.
export async function listTenantMergeChoices(
  tenantId: string,
  propertyId: string,
): Promise<{ units: string[]; choices: MergeChoice[] }> {
  await requireAdmin();
  const [self, others] = await Promise.all([
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        name: true,
        leases: { select: { status: true, unit: { select: { label: true, unitType: { select: { propertyId: true } } } } } },
      },
    }),
    prisma.tenant.findMany({
      where: { id: { not: tenantId }, leases: { some: { unit: { unitType: { propertyId } } } } },
      select: {
        id: true,
        name: true,
        contactInfo: true,
        leases: {
          orderBy: { startDate: "desc" },
          select: { status: true, unit: { select: { label: true, unitType: { select: { propertyId: true } } } } },
        },
      },
    }),
  ]);
  if (!self) return { units: [], choices: [] };
  const selfMarkets = self.leases.map((lease) => lease.unit.unitType.propertyId);
  const choices = sortMergeChoices(
    others
      .filter((tenant) => inSameMarket(selfMarkets, tenant.leases.map((lease) => lease.unit.unitType.propertyId)))
      .map((tenant) => ({
        id: tenant.id,
        name: tenant.name,
        contactInfo: tenant.contactInfo,
        units: [...new Set(tenant.leases.filter((lease) => lease.status === "ACTIVE").map((lease) => lease.unit.label))],
      })),
    self.name,
  );
  const activeUnits = self.leases.filter((lease) => lease.status === "ACTIVE").map((lease) => lease.unit.label);
  return { units: [...new Set(activeUnits)], choices };
}

export type MergeTenantsResult =
  | { ok: true; movedUnits: number }
  | { ok: false; error: "notFound" | "sameTenant" | "differentMarket" };

// Moves every lease (with its rent, bills and receipts) and document of `removeTenantId`
// onto `keepTenantId`, then deletes the empty record. Admin-only: it cannot be undone from the app.
export async function mergeTenants(formData: FormData): Promise<MergeTenantsResult> {
  const user = await requireAdmin();
  const keepTenantId = formData.get("keepTenantId");
  const removeTenantId = formData.get("removeTenantId");
  if (typeof keepTenantId !== "string" || typeof removeTenantId !== "string" || !keepTenantId || !removeTenantId) {
    return { ok: false, error: "notFound" };
  }
  if (keepTenantId === removeTenantId) return { ok: false, error: "sameTenant" };

  const select = {
    id: true, name: true, contactInfo: true, type: true, nidNumber: true,
    businessRegistrationNumber: true, occupation: true, notes: true,
    leases: { select: { id: true, unit: { select: { label: true, unitType: { select: { propertyId: true } } } } } },
  } as const;

  const result = await prisma.$transaction(async (tx) => {
    const [keep, remove] = await Promise.all([
      tx.tenant.findUnique({ where: { id: keepTenantId }, select }),
      tx.tenant.findUnique({ where: { id: removeTenantId }, select }),
    ]);
    if (!keep || !remove) return "notFound" as const;
    const markets = (tenant: typeof keep) => tenant.leases.map((lease) => lease.unit.unitType.propertyId);
    if (!inSameMarket(markets(keep), markets(remove))) return "differentMarket" as const;
    await tx.tenantLease.updateMany({ where: { tenantId: remove.id }, data: { tenantId: keep.id } });
    await tx.document.updateMany({ where: { tenantId: remove.id }, data: { tenantId: keep.id } });
    await tx.tenant.update({ where: { id: keep.id }, data: mergedTenantFields(keep, remove) });
    await tx.tenant.delete({ where: { id: remove.id } });
    return { keep, remove };
  }, { isolationLevel: "Serializable" });
  if (typeof result === "string") return { ok: false, error: result };

  const { keep, remove } = result;
  const units = remove.leases.map((lease) => lease.unit.label);
  await recordAudit(user, {
    action: "tenant.merge",
    entity: "Tenant",
    entityId: keep.id,
    propertyId: remove.leases[0]?.unit.unitType.propertyId ?? keep.leases[0]?.unit.unitType.propertyId ?? null,
    summary: `"${remove.name}" joined into "${keep.name}" (${units.join(", ") || "no units"})`,
    details: { kept: auditSnapshot({ ...keep, leases: undefined }), removed: auditSnapshot({ ...remove, leases: undefined }), movedLeaseIds: remove.leases.map((l) => l.id) },
  });

  for (const path of ["/[locale]/tenants/[id]", "/[locale]/tenants", "/[locale]/rent", "/[locale]/properties/[id]", "/[locale]/utility-bills"]) {
    revalidatePath(path, "page");
  }
  return { ok: true, movedUnits: remove.leases.length };
}
