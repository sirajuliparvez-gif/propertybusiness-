"use server";

import { importWorkbook } from "@/lib/import-export/import";
import type { ImportResult } from "@/lib/import-export/types";
import { requireAdmin } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit";

// An Excel workbook is parsed fully in memory, so an oversized upload is
// refused up front instead of exhausting the server.
const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

// Why a file was not read. An error thrown from here would reach the page as an English sentence
// about "production builds", so it is answered instead.
export type ImportRefusal = { problem: "noFile" | "tooBig" | "notExcel" | "noSheets" };

export async function importDataAction(formData: FormData): Promise<ImportResult | ImportRefusal> {
  // Bulk import writes owners, properties, leases and money rows, so it is
  // admin-only and the batch records who ran it.
  const user = await requireAdmin();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { problem: "noFile" };
  }
  if (file.size > MAX_IMPORT_BYTES) {
    return { problem: "tooBig" };
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  // Every .xlsx is a zip file and starts with these two letters; an old .xls, a PDF or a photo does not.
  if (buffer.subarray(0, 2).toString("latin1") !== "PK") return { problem: "notExcel" };
  const result = await importWorkbook(buffer, file.name, user.id);
  if (!result) return { problem: "noSheets" };
  await recordAudit(user, {
    action: "import.run",
    entity: "ImportBatch",
    summary: `Bulk import of ${file.name} (${Math.round(file.size / 1024)} KB)`,
    details: { fileName: file.name, bytes: file.size },
  });
  return result;
}
