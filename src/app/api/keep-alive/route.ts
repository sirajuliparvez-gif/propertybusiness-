import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// Supabase's free plan pauses a database that sees no use for a week. Vercel calls this once a
// day (vercel.json "crons") so a quiet week, such as a holiday, does not pause it.
// Vercel sends "Authorization: Bearer <CRON_SECRET>" by itself once CRON_SECRET is set in the
// project's settings. Without that setting this route refuses everyone, so it cannot be used
// from outside to load the database.
function sameSecret(given: string, expected: string) {
  // Hash both first: equal lengths for timingSafeEqual, and the comparison takes the same time
  // whatever was sent.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  }
  const header = req.headers.get("authorization") ?? "";
  if (!sameSecret(header, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // A real read on a real table (not just "select 1"), so it counts as use of the database.
  // It only reads; nothing is written.
  const properties = await prisma.property.count();
  return NextResponse.json({ ok: true, properties, at: new Date().toISOString() }, {
    headers: { "Cache-Control": "no-store" },
  });
}
