import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb, type Db } from "@/db";
import { announcement, auditLog, profile, user } from "@/db/schema";
import { listBoard, localized, saveAnnouncement, setAnnouncementArchived } from "@/lib/announcements";
import { ensureProfile } from "@/lib/membership";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("announcements (postgres)", () => {
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const conn = createDb(url!);
    db = conn.db;
    close = () => conn.client.end();
    await migrate(db, { migrationsFolder: "drizzle" });
  });
  afterAll(async () => close?.());
  beforeEach(async () => {
    await db.execute(sql`truncate table "user", announcement restart identity cascade`);
  });

  async function actor(over: Partial<typeof profile.$inferInsert> = {}) {
    const id = randomUUID();
    await db.insert(user).values({ id, name: "", email: `${id}@test.local` });
    await ensureProfile(db, id);
    await db
      .update(profile)
      .set({ status: "approved", ...over })
      .where(eq(profile.userId, id));
    const [p] = await db.select().from(profile).where(eq(profile.userId, id));
    return { userId: id, profile: p };
  }
  const text = (zh?: [string, string], en?: [string, string]) => ({
    title: { zh: zh?.[0], en: en?.[0] },
    body: { zh: zh?.[1], en: en?.[1] },
    pinned: false,
  });

  it("only admins can publish, and every change is logged", async () => {
    const member = await actor();
    expect(await saveAnnouncement(db, member, text(["公告", "内容"]))).toEqual({ ok: false, error: "forbidden" });
    const admin = await actor({ role: "admin" });
    const res = await saveAnnouncement(db, admin, text(["新版本上线", "我们加了社区功能。"]));
    expect(res.ok).toBe(true);
    const id = (res as { id: string }).id;
    expect((await saveAnnouncement(db, admin, { ...text(["新版本上线", "改一下内容。"]), id })).ok).toBe(true);
    expect(await setAnnouncementArchived(db, admin, id, true)).toEqual({ ok: true });
    const actions = (await db.select().from(auditLog).where(eq(auditLog.targetId, id))).map((r) => r.action).sort();
    expect(actions).toEqual(["announcement.archived", "announcement.created", "announcement.updated"]);
  });

  it("needs a title and text in at least one language, within limits", async () => {
    const admin = await actor({ role: "admin" });
    expect(await saveAnnouncement(db, admin, text())).toEqual({ ok: false, error: "missing" });
    expect(await saveAnnouncement(db, admin, text(["只有标题", ""]))).toEqual({ ok: false, error: "incomplete" });
    expect(await saveAnnouncement(db, admin, text(["标题", "x".repeat(4001)]))).toEqual({
      ok: false,
      error: "too-long",
    });
    expect(
      await saveAnnouncement(db, admin, { ...text(["标题", "内容"]), endsAt: new Date(Date.now() - 1000) }),
    ).toEqual({ ok: false, error: "bad-date" });
    expect((await saveAnnouncement(db, admin, text(undefined, ["Only English", "That's fine too."]))).ok).toBe(true);
  });

  it("the board shows live announcements, pinned first; taken-down and expired ones are hidden", async () => {
    const admin = await actor({ role: "admin" });
    const save = async (title: string, extra: object = {}) =>
      ((await saveAnnouncement(db, admin, { ...text([title, "内容"]), ...extra })) as { id: string }).id;
    await save("old");
    const pinned = await save("pinned", { pinned: true });
    await save("newest");
    const gone = await save("taken down");
    await setAnnouncementArchived(db, admin, gone, true);
    const soon = await save("expiring", { endsAt: new Date(Date.now() + 60_000) });
    await db
      .update(announcement)
      .set({ endsAt: new Date(Date.now() - 1000) })
      .where(eq(announcement.id, soon));

    const board = await listBoard(db, admin.userId);
    expect(board[0].id).toBe(pinned);
    expect(board.map((a) => a.title.zh)).toEqual(["pinned", "newest", "old"]);
  });

  it("members read their language, or the other one when that's all there is", () => {
    const both = { title: { zh: "公告", en: "Notice" }, body: { zh: "内容", en: "Text" } };
    expect(localized(both, "en")).toEqual({ lang: "en", title: "Notice", body: "Text" });
    expect(localized(both, "zh")).toEqual({ lang: "zh", title: "公告", body: "内容" });
    expect(localized({ title: { zh: "公告" }, body: { zh: "内容" } }, "en")).toEqual({
      lang: "zh",
      title: "公告",
      body: "内容",
    });
  });
});
