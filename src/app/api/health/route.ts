import { sql } from "drizzle-orm";
import { getDb } from "@/db";

/**
 * Uptime check for an external monitor: 200 when the app can reach its database,
 * 503 when it can't. Says nothing else (no version, no counts, no user data).
 */
export async function GET() {
  try {
    await getDb().execute(sql`select 1`);
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
