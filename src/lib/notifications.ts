import { randomUUID } from "node:crypto";
import { and, count, desc, eq, isNotNull, isNull, lt } from "drizzle-orm";
import type { Db } from "@/db";
import { notification, type NotificationKind } from "@/db/schema";

/**
 * In-app notifications: "something happened, tap to see it".
 *
 * Deliberately vague: the stored row has no community name, question text or
 * amounts — only a kind, an outcome and the page to open. The wording comes
 * from the dictionary, so a glance at the list (or someone looking over a
 * shoulder) reveals nothing sensitive. There are no emails or push messages.
 */

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export const NOTIFICATION_OUTCOMES = {
  application: ["approved"],
  "community-application": ["approved", "rejected"],
  proposal: ["approved", "rejected"],
  "responder-application": ["approved", "rejected"],
  question: ["answered", "expired"],
  dispute: ["refunded", "partial", "rejected"],
} as const satisfies Record<NotificationKind, readonly string[]>;

export type NotificationInput = {
  [K in NotificationKind]: {
    userId: string;
    kind: K;
    outcome: (typeof NOTIFICATION_OUTCOMES)[K][number];
    href: string;
  };
}[NotificationKind];

/** Read ones older than this are deleted by the daily cleanup; unread ones after twice as long. */
export const NOTIFICATION_KEEP_DAYS = 60;

/** Record a notification. Call it inside the transaction that made the change, so both happen or neither. */
export async function notify(db: Db | Tx, input: NotificationInput) {
  if (!input.href.startsWith("/")) throw new Error("notification href must be a path");
  await db.insert(notification).values({ id: randomUUID(), ...input });
}

export async function listNotifications(db: Db, userId: string, limit = 50) {
  return db
    .select()
    .from(notification)
    .where(eq(notification.userId, userId))
    .orderBy(desc(notification.createdAt))
    .limit(limit);
}

export async function unreadCount(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(notification)
    .where(and(eq(notification.userId, userId), isNull(notification.readAt)));
  return row?.n ?? 0;
}

/** Marks one as read and returns the page to open (null if it isn't theirs). */
export async function openNotification(db: Db, userId: string, id: string): Promise<string | null> {
  const [row] = await db
    .select({ href: notification.href, readAt: notification.readAt })
    .from(notification)
    .where(and(eq(notification.id, id), eq(notification.userId, userId)));
  if (!row) return null;
  if (!row.readAt) await db.update(notification).set({ readAt: new Date() }).where(eq(notification.id, id));
  return row.href;
}

export async function markAllRead(db: Db, userId: string) {
  await db
    .update(notification)
    .set({ readAt: new Date() })
    .where(and(eq(notification.userId, userId), isNull(notification.readAt)));
}

/** Old notifications serve no one; delete them (run from the daily cron). */
export async function purgeOldNotifications(db: Db, now = new Date()) {
  const day = 24 * 60 * 60_000;
  const readBefore = new Date(now.getTime() - NOTIFICATION_KEEP_DAYS * day);
  const anyBefore = new Date(now.getTime() - 2 * NOTIFICATION_KEEP_DAYS * day);
  await db.delete(notification).where(and(isNotNull(notification.readAt), lt(notification.createdAt, readBefore)));
  await db.delete(notification).where(lt(notification.createdAt, anyBefore));
}
