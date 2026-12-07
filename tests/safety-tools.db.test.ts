import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb, type Db } from "@/db";
import {
  circle,
  circleMember,
  community,
  communityApplication,
  communityMember,
  post,
  profile,
  user,
} from "@/db/schema";
import {
  blockMember,
  createComment,
  createPost,
  createReport,
  editPost,
  listBlocked,
  listCirclePosts,
  listComments,
  listFeed,
  loadPost,
  unblockMember,
  type Actor,
} from "@/lib/community";
import { needsSensitiveConsent, giveSensitiveConsent, withdrawSensitiveConsent } from "@/lib/communities";
import { buildDataExport } from "@/lib/data-export";
import { ensureProfile } from "@/lib/membership";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("blocking, editing, export, consent (postgres)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let circleId: string;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const conn = createDb(url!);
    db = conn.db;
    close = () => conn.client.end();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const c of await db.select().from(community)) ids[c.slug] = c.id;
  });
  afterAll(async () => close?.());
  beforeEach(async () => {
    await db.execute(sql`truncate table "user", circle restart identity cascade`);
    circleId = randomUUID();
    await db.insert(circle).values({
      id: circleId,
      slug: `c${circleId.slice(0, 6)}`,
      name: { en: "C" },
      description: { en: "d" },
      visibility: "open",
    });
  });

  let n = 0;
  async function actor(over: Partial<typeof profile.$inferInsert> = {}): Promise<Actor> {
    const id = randomUUID();
    await db.insert(user).values({ id, name: "", email: `${id}@t.local` });
    await ensureProfile(db, id);
    await db
      .update(profile)
      .set({ status: "approved", approvedAt: new Date(), handle: `p${++n}_${id.slice(0, 4)}`, trustLevel: 1, ...over })
      .where(eq(profile.userId, id));
    const [p] = await db.select().from(profile).where(eq(profile.userId, id));
    await db.insert(circleMember).values({ circleId, userId: id, status: "active" });
    return { userId: id, profile: p, staffMfa: "ok" };
  }
  const handleOf = (a: Actor) => (a.profile as unknown as { handle: string }).handle;

  it("blocking hides both people's posts and comments from each other, and stops replies", async () => {
    const a = await actor();
    const b = await actor();
    const c = await actor();
    const { id: aPost } = (await createPost(db, a, { circleId, title: "From A", body: "Hello" })) as { id: string };
    const { id: bPost } = (await createPost(db, b, { circleId, title: "From B", body: "Hi" })) as { id: string };
    await createComment(db, b, { postId: aPost, body: "B replies" });

    expect(await blockMember(db, a, handleOf(a))).toEqual({ ok: false, error: "own-content" });
    expect(await blockMember(db, a, `@${handleOf(b)}`)).toEqual({ ok: true });

    // A no longer sees B, and B no longer sees A — in lists, on post pages and in comments.
    expect((await listCirclePosts(db, circleId, a.userId)).map((p) => p.id)).toEqual([aPost]);
    expect((await listCirclePosts(db, circleId, b.userId)).map((p) => p.id)).toEqual([bPost]);
    expect((await listFeed(db, a.userId)).map((p) => p.id)).toEqual([aPost]);
    expect(await loadPost(db, a, bPost)).toBeNull();
    expect(await loadPost(db, b, aPost)).toBeNull();
    expect(await listComments(db, aPost, false, a.userId)).toEqual([]);
    expect(await createComment(db, b, { postId: aPost, body: "Still there?" })).toEqual({
      ok: false,
      error: "not-found",
    });
    // Everyone else sees both as before.
    expect((await listCirclePosts(db, circleId, c.userId)).length).toBe(2);
    expect((await listComments(db, aPost, false, c.userId)).length).toBe(1);
    // Only the blocker's own list shows it; B can't find out who blocked them.
    expect((await listBlocked(db, a.userId)).map((x) => x.handle)).toEqual([handleOf(b)]);
    expect(await listBlocked(db, b.userId)).toEqual([]);

    expect(await unblockMember(db, a, handleOf(b))).toEqual({ ok: true });
    expect((await listCirclePosts(db, circleId, a.userId)).length).toBe(2);
  });

  it("authors edit their own posts, but not while a report about them is open", async () => {
    const a = await actor();
    const b = await actor();
    const { id } = (await createPost(db, a, { circleId, title: "Typo", body: "Teh text" })) as { id: string };
    expect(await editPost(db, b, { postId: id, title: "Hacked", body: "x" })).toEqual({
      ok: false,
      error: "not-found",
    });
    expect(await editPost(db, a, { postId: id, title: "", body: "x" })).toEqual({ ok: false, error: "invalid-input" });
    expect(await editPost(db, a, { postId: id, title: "Fixed", body: "The text" })).toEqual({ ok: true });
    const [p] = await db.select().from(post).where(eq(post.id, id));
    expect(p).toMatchObject({ title: "Fixed", body: "The text" });
    expect(p.editedAt).not.toBeNull();

    await createReport(db, b, { targetType: "post", targetId: id, reason: "harassment" });
    expect(await editPost(db, a, { postId: id, title: "Innocent", body: "Nothing to see" })).toEqual({
      ok: false,
      error: "under-review",
    });
  });

  it("exports a member's own data — not who reported them, not other people's texts", async () => {
    const a = await actor({ pronouns: "they" });
    const b = await actor();
    const { id } = (await createPost(db, a, { circleId, title: "Mine", body: "My words" })) as { id: string };
    await createPost(db, b, { circleId, title: "Theirs", body: "Their words" });
    await createReport(db, b, { targetType: "post", targetId: id, reason: "spam" });
    await blockMember(db, a, handleOf(b));
    const data = await buildDataExport(db, a.userId, "a@example.org");
    expect(data.account).toMatchObject({ email: "a@example.org", pronouns: "they" });
    expect(data.posts.map((p) => p.title)).toEqual(["Mine"]);
    expect(data.blocked.map((x) => x.handle)).toEqual([handleOf(b)]);
    expect(data.reportsMade).toEqual([]); // B's report about A is not A's data
    expect(JSON.stringify(data)).not.toContain("Their words");
  });

  it("members who joined before consent was asked are asked once; withdrawing leaves LGBTQ communities only", async () => {
    const m = await actor({ sensitiveConsentAt: null });
    await db.insert(communityMember).values([
      { communityId: ids.gay, userId: m.userId, kind: "identity" },
      { communityId: ids.trans, userId: m.userId, kind: "gender" },
      { communityId: ids.books, userId: m.userId, kind: "interest" },
    ]);
    await db.insert(communityApplication).values({
      id: randomUUID(),
      userId: m.userId,
      communityId: ids.bi,
      answer: "Switching, maybe.",
    });
    expect(await needsSensitiveConsent(db, m.userId)).toBe(true);
    await giveSensitiveConsent(db, m.userId);
    expect(await needsSensitiveConsent(db, m.userId)).toBe(false);

    await withdrawSensitiveConsent(db, m.userId);
    const left = await db
      .select({ id: communityMember.communityId })
      .from(communityMember)
      .where(eq(communityMember.userId, m.userId));
    expect(left.map((r) => r.id)).toEqual([ids.books]);
    const [app] = await db
      .select()
      .from(communityApplication)
      .where(and(eq(communityApplication.userId, m.userId), eq(communityApplication.communityId, ids.bi)));
    expect(app).toMatchObject({ status: "withdrawn", answer: null });
    expect((await db.select().from(profile).where(eq(profile.userId, m.userId)))[0].sensitiveConsentAt).toBeNull();
    // Nothing left to ask about.
    expect(await needsSensitiveConsent(db, m.userId)).toBe(false);
  });
});
