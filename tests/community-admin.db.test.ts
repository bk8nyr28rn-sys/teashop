import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb, type Db } from "@/db";
import { circle, circleMember, community, communityMember, communityProposal, post, profile, user } from "@/db/schema";
import { listBoard, saveAnnouncement } from "@/lib/announcements";
import {
  createInterestCommunity,
  decideProposal,
  latestProposal,
  proposeInterestCommunity,
  setCommunityClosed,
  updateCommunityText,
} from "@/lib/community-admin";
import { getCommunity, joinInterestCommunity, listCommunities } from "@/lib/communities";
import { listFeed, loadPost } from "@/lib/community";
import { ensureProfile } from "@/lib/membership";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("community management (postgres)", () => {
  let db: Db;
  let close: () => Promise<void>;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const conn = createDb(url!);
    db = conn.db;
    close = () => conn.client.end();
    await migrate(db, { migrationsFolder: "drizzle" });
  });
  afterAll(async () => close?.());
  beforeEach(async () => {
    await db.execute(sql`truncate table "user", announcement restart identity cascade`);
    // Communities created by earlier tests in this file (the seeded ones stay).
    const seeded = sql`('lesbian','gay','bi','trans','queer','books','sports','games','travel','music','film')`;
    await db.execute(
      sql`delete from circle where community_id in (select id from community where slug not in ${seeded})`,
    );
    await db.execute(sql`delete from community where slug not in ${seeded}`);
    await db.execute(sql`update community set archived_at = null`);
    for (const c of await db.select().from(community)) ids[c.slug] = c.id;
  });

  async function actor(over: Partial<typeof profile.$inferInsert> = {}) {
    const id = randomUUID();
    await db.insert(user).values({ id, name: "", email: `${id}@test.local` });
    await ensureProfile(db, id);
    await db
      .update(profile)
      .set({ status: "approved", trustLevel: 1, handle: `u${id.slice(0, 8)}`, ...over })
      .where(eq(profile.userId, id));
    const [p] = await db.select().from(profile).where(eq(profile.userId, id));
    return { userId: id, profile: p };
  }
  const reason = "Lots of us knit and want to share patterns.";

  it("members (trust 1+) propose interest communities, one open proposal at a time", async () => {
    const newbie = await actor({ trustLevel: 0 });
    expect(
      await proposeInterestCommunity(db, newbie, { name: "Knitting", description: "Patterns and yarn talk.", reason }),
    ).toEqual({
      ok: false,
      error: "forbidden",
    });
    const m = await actor();
    expect(
      await proposeInterestCommunity(db, m, { name: "读书", description: "Already exists here.", reason }),
    ).toEqual({
      ok: false,
      error: "name-taken",
    });
    expect(await proposeInterestCommunity(db, m, { name: "Knitting", description: "abc", reason })).toEqual({
      ok: false,
      error: "invalid-description",
    });
    expect(
      await proposeInterestCommunity(db, m, { name: "Knitting", description: "Patterns and yarn talk.", reason }),
    ).toEqual({
      ok: true,
    });
    expect(
      await proposeInterestCommunity(db, m, { name: "Cooking", description: "Recipes and dinners.", reason }),
    ).toEqual({
      ok: false,
      error: "already-pending",
    });
    expect(await latestProposal(db, m.userId)).toMatchObject({ name: "Knitting", status: "pending" });
  });

  it("approval creates the community with a chat topic; the proposer is its moderator; the reason is deleted", async () => {
    const m = await actor();
    await proposeInterestCommunity(db, m, { name: "编织", description: "毛线、图样和作品分享。", reason });
    const [p] = await db.select().from(communityProposal).where(eq(communityProposal.userId, m.userId));
    const member = await actor();
    expect(await decideProposal(db, member, { proposalId: p.id, decision: "approved" })).toEqual({
      ok: false,
      error: "forbidden",
    });
    const admin = await actor({ role: "admin", trustLevel: 3 });
    const res = await decideProposal(db, admin, {
      proposalId: p.id,
      decision: "approved",
      name: { zh: "编织", en: "Knitting" },
      description: { zh: "毛线、图样和作品分享。", en: "Yarn, patterns and finished pieces." },
    });
    expect(res).toMatchObject({ ok: true, slug: "knitting" });
    const [c] = await db.select().from(community).where(eq(community.slug, "knitting"));
    expect(c).toMatchObject({ kind: "interest", name: { zh: "编织", en: "Knitting" } });
    const [topic] = await db.select().from(circle).where(eq(circle.communityId, c.id));
    expect(topic.slug).toBe("knitting-chat");
    const [membership] = await db
      .select()
      .from(communityMember)
      .where(and(eq(communityMember.communityId, c.id), eq(communityMember.userId, m.userId)));
    expect(membership.role).toBe("moderator");
    const [topicRole] = await db
      .select()
      .from(circleMember)
      .where(and(eq(circleMember.circleId, topic.id), eq(circleMember.userId, m.userId)));
    expect(topicRole.role).toBe("moderator");
    const [after] = await db.select().from(communityProposal).where(eq(communityProposal.id, p.id));
    expect(after).toMatchObject({ status: "approved", reason: null, communityId: c.id });
    expect(await latestProposal(db, m.userId)).toMatchObject({ status: "approved", communitySlug: "knitting" });
  });

  it("declined proposals keep nothing but the outcome", async () => {
    const m = await actor();
    await proposeInterestCommunity(db, m, { name: "Crypto", description: "Coins and charts.", reason });
    const [p] = await db.select().from(communityProposal).where(eq(communityProposal.userId, m.userId));
    const admin = await actor({ role: "admin", trustLevel: 3 });
    expect(await decideProposal(db, admin, { proposalId: p.id, decision: "rejected" })).toEqual({
      ok: true,
      slug: undefined,
    });
    const [after] = await db.select().from(communityProposal).where(eq(communityProposal.id, p.id));
    expect(after).toMatchObject({ status: "rejected", reason: null, communityId: null });
  });

  it("admins create and rename communities; one language is enough", async () => {
    const admin = await actor({ role: "admin", trustLevel: 3 });
    const res = await createInterestCommunity(db, admin, {
      name: { en: "Test Hiking" },
      description: { en: "Trails and weekend walks." },
    });
    expect(res).toMatchObject({ ok: true, slug: "test-hiking" });
    const [c] = await db.select().from(community).where(eq(community.slug, "test-hiking"));
    expect(c.name).toEqual({ en: "Test Hiking", zh: "Test Hiking" });
    expect(
      await updateCommunityText(db, admin, {
        communityId: ids.lesbian,
        name: { zh: "女同", en: "Lesbians" },
        description: { zh: "女生们的地方。", en: "A place for women who love women." },
      }),
    ).toEqual({ ok: true });
    expect(
      await updateCommunityText(db, admin, {
        communityId: ids.gay,
        name: { zh: "女同" },
        description: { zh: "重名应该被拒绝。" },
      }),
    ).toEqual({ ok: false, error: "name-taken" });
  });

  it("closing an interest community hides it and locks its content; LGBTQ ones can't be closed", async () => {
    const admin = await actor({ role: "admin", trustLevel: 3 });
    expect(await setCommunityClosed(db, admin, { communityId: ids.lesbian, closed: true })).toEqual({
      ok: false,
      error: "not-interest",
    });
    const m = await actor();
    expect(await joinInterestCommunity(db, m, ids.books)).toEqual({ ok: true });
    // Other suites clear circles, so give books a topic of its own here.
    const topic = { id: randomUUID() };
    await db.insert(circle).values({
      id: topic.id,
      slug: `books-${topic.id.slice(0, 6)}`,
      name: { en: "t" },
      description: { en: "t" },
      visibility: "open",
      communityId: ids.books,
    });
    await db.insert(circleMember).values({ circleId: topic.id, userId: m.userId, status: "active" });
    const postId = randomUUID();
    await db
      .insert(post)
      .values({ id: postId, circleId: topic.id, authorId: m.userId, title: "Reading", body: "Book talk" });
    expect((await listFeed(db, m.userId)).map((x) => x.id)).toEqual([postId]);

    expect(await setCommunityClosed(db, admin, { communityId: ids.books, closed: true })).toEqual({ ok: true });
    expect((await listCommunities(db, m.userId)).some((c) => c.slug === "books")).toBe(false);
    expect(await getCommunity(db, m, "books")).toBeNull();
    expect(await loadPost(db, m, postId)).toBeNull();
    expect(await listFeed(db, m.userId)).toEqual([]);
    expect(await joinInterestCommunity(db, m, ids.books)).toEqual({ ok: false, error: "not-found" });

    await setCommunityClosed(db, admin, { communityId: ids.books, closed: false });
    expect((await listFeed(db, m.userId)).map((x) => x.id)).toEqual([postId]);
    // Leave no stray circle behind for suites that inspect the seeded ones.
    await db.delete(circle).where(eq(circle.id, topic.id));
  });

  it("announcements can go to one community only", async () => {
    const admin = await actor({ role: "admin", trustLevel: 3 });
    const inside = await actor();
    await joinInterestCommunity(db, inside, ids.games);
    const outside = await actor();
    const text = (title: string) => ({ title: { zh: title }, body: { zh: "内容" }, pinned: false });
    await saveAnnouncement(db, admin, text("给所有人"));
    await saveAnnouncement(db, admin, { ...text("只给游戏社区"), communityId: ids.games });
    const titles = async (userId: string) => (await listBoard(db, userId)).map((a) => a.title.zh).sort();
    expect(await titles(inside.userId)).toEqual(["只给游戏社区", "给所有人"]);
    expect(await titles(outside.userId)).toEqual(["给所有人"]);
  });
});
