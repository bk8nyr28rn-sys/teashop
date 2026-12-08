import { randomUUID } from "node:crypto";
import { and, desc, eq, getTableColumns, gt, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import {
  announcement,
  auditLog,
  community,
  communityMember,
  type Announcement,
  type AnnouncementText,
} from "@/db/schema";
import { canEnterMemberArea, type Viewer } from "./permissions";

/**
 * The announcement board: admins write, members read (Home and
 * /announcements). Text can be in one or both languages. An announcement can
 * go to every member or only to the members of one community.
 */

export type Actor = { userId: string; profile: Viewer };
export const ANNOUNCEMENT_LIMITS = { title: 120, body: 4000 } as const;
const LANGS = ["zh", "en"] as const;

export type AnnouncementError = "forbidden" | "not-found" | "missing" | "incomplete" | "too-long" | "bad-date";
type Fail = { ok: false; error: AnnouncementError };
const fail = (error: AnnouncementError): Fail => ({ ok: false, error });
const isAdmin = (a: Actor) => canEnterMemberArea(a.profile) && a.profile.role === "admin";

/** Live announcements this member may see (everyone's, plus their communities'), pinned first, newest first. */
export async function listBoard(db: Db, userId: string, limit = 50, now = new Date()) {
  return db
    .select({
      ...getTableColumns(announcement),
      /** Published in the last three days (computed here: components must not read the clock). */
      isNew: sql<boolean>`${announcement.createdAt} > now() - interval '3 days'`,
    })
    .from(announcement)
    .where(
      and(
        isNull(announcement.archivedAt),
        or(isNull(announcement.endsAt), gt(announcement.endsAt, now)),
        or(
          isNull(announcement.communityId),
          sql`exists (select 1 from ${communityMember} m join ${community} c on c.id = m.community_id
            where m.community_id = ${announcement.communityId} and m.user_id = ${userId} and c.archived_at is null)`,
        ),
      ),
    )
    .orderBy(desc(announcement.pinned), desc(announcement.createdAt))
    .limit(limit);
}

/** Everything, including taken-down and expired ones (admin console). */
export async function listAllAnnouncements(db: Db, limit = 100) {
  return db
    .select({
      ...getTableColumns(announcement),
      expired: sql<boolean>`(${announcement.endsAt} is not null and ${announcement.endsAt} <= now())`,
      audienceName: community.name,
    })
    .from(announcement)
    .leftJoin(community, eq(community.id, announcement.communityId))
    .orderBy(desc(announcement.createdAt))
    .limit(limit);
}

export async function getAnnouncement(db: Db, id: string) {
  const [row] = await db.select().from(announcement).where(eq(announcement.id, id));
  return row ?? null;
}

/** The member's language, or the other one when that's all there is. */
export function localized(a: Pick<Announcement, "title" | "body">, locale: string) {
  const order = locale === "zh" ? (["zh", "en"] as const) : (["en", "zh"] as const);
  const lang = order.find((l) => a.title[l] && a.body[l]) ?? order[0];
  return { lang, title: a.title[lang] ?? "", body: a.body[lang] ?? "" };
}

export type AnnouncementInput = {
  id?: string;
  title: AnnouncementText;
  body: AnnouncementText;
  pinned: boolean;
  endsAt?: Date | null;
  /** Only this community's members see it; null or missing = every member. */
  communityId?: string | null;
};

function clean(input: AnnouncementInput): { title: AnnouncementText; body: AnnouncementText } | Fail {
  const title: AnnouncementText = {};
  const body: AnnouncementText = {};
  for (const l of LANGS) {
    const t = (input.title[l] ?? "").trim();
    const b = (input.body[l] ?? "").trim();
    if (!t && !b) continue;
    if (!t || !b) return fail("incomplete");
    if (t.length > ANNOUNCEMENT_LIMITS.title || b.length > ANNOUNCEMENT_LIMITS.body) return fail("too-long");
    title[l] = t;
    body[l] = b;
  }
  if (!Object.keys(title).length) return fail("missing");
  return { title, body };
}

/** Create (no id) or edit an announcement. Admins only; every change is logged. */
export async function saveAnnouncement(
  db: Db,
  actor: Actor,
  input: AnnouncementInput,
): Promise<{ ok: true; id: string } | Fail> {
  if (!isAdmin(actor)) return fail("forbidden");
  const text = clean(input);
  if ("ok" in text) return text;
  if (input.endsAt && input.endsAt.getTime() <= Date.now()) return fail("bad-date");
  if (input.communityId) {
    const [c] = await db.select({ id: community.id }).from(community).where(eq(community.id, input.communityId));
    if (!c) return fail("not-found");
  }
  const values = {
    ...text,
    pinned: input.pinned,
    endsAt: input.endsAt ?? null,
    communityId: input.communityId || null,
    updatedAt: new Date(),
  };

  let id = input.id;
  if (id) {
    const rows = await db
      .update(announcement)
      .set(values)
      .where(eq(announcement.id, id))
      .returning({ id: announcement.id });
    if (!rows.length) return fail("not-found");
  } else {
    id = randomUUID();
    await db.insert(announcement).values({ id, authorId: actor.userId, ...values });
  }
  await audit(db, actor.userId, input.id ? "announcement.updated" : "announcement.created", id);
  return { ok: true, id };
}

/** Take an announcement down (or put it back). */
export async function setAnnouncementArchived(
  db: Db,
  actor: Actor,
  id: string,
  archived: boolean,
): Promise<{ ok: true } | Fail> {
  if (!isAdmin(actor)) return fail("forbidden");
  const rows = await db
    .update(announcement)
    .set({ archivedAt: archived ? new Date() : null, updatedAt: new Date() })
    .where(eq(announcement.id, id))
    .returning({ id: announcement.id });
  if (!rows.length) return fail("not-found");
  await audit(db, actor.userId, archived ? "announcement.archived" : "announcement.restored", id);
  return { ok: true };
}

async function audit(db: Db, actorId: string, action: string, id: string) {
  await db.insert(auditLog).values({ id: randomUUID(), actorId, action, targetType: "announcement", targetId: id });
}
