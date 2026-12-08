import { getDb } from "@/db";
import { getViewer, isFreshSession } from "@/lib/dal";
import { buildDataExport, logDataExport } from "@/lib/data-export";

/**
 * Download of the member's own data (JSON). Only from a session signed in
 * within the last few minutes, so a borrowed, already-open phone can't take it.
 */
export async function GET() {
  const viewer = await getViewer();
  if (!viewer) return new Response("Sign in first", { status: 401 });
  if (!isFreshSession(viewer)) return new Response("Sign in again first", { status: 403 });
  const db = getDb();
  const data = await buildDataExport(db, viewer.userId, viewer.email);
  await logDataExport(db, viewer.userId);
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      // A neutral file name: downloads folders are visible to others too.
      "Content-Disposition": `attachment; filename="account-data-${day}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
