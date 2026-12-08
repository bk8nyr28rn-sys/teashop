import { and, eq, or, sql, type SQLWrapper } from "drizzle-orm";
import type { Db } from "@/db";
import { block } from "@/db/schema";

/**
 * Blocking hides two people's posts and comments from each other, both ways,
 * everywhere — so the blocked person can't tell from what they see, and isn't told.
 */

/** SQL condition: true unless the viewer and the author have blocked each other (either way). */
export function notBlockedBetween(viewerId: string, authorId: SQLWrapper) {
  return sql`not exists (select 1 from ${block} b where (b.blocker_id = ${viewerId} and b.blocked_id = ${authorId}) or (b.blocker_id = ${authorId} and b.blocked_id = ${viewerId}))`;
}

/** Whether either of the two has blocked the other. */
export async function blockedBetween(db: Db, a: string, b: string | null): Promise<boolean> {
  if (!b || a === b) return false;
  const [row] = await db
    .select({ one: sql<number>`1` })
    .from(block)
    .where(or(and(eq(block.blockerId, a), eq(block.blockedId, b)), and(eq(block.blockerId, b), eq(block.blockedId, a))))
    .limit(1);
  return !!row;
}
