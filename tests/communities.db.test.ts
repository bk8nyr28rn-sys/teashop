import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb, type Db } from "@/db";
import {
  application,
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
  applyToCommunity,
  decideCommunityApplication,
  getCommunity,
  listCommunityApplications,
  redeemCommunityInvite,
  setCommunityModerator,
} from "@/lib/communities";
import { listFeed, loadPost } from "@/lib/community";
import { createInvite, decideApplication, ensureProfile, redeemInvite, submitApplication } from "@/lib/membership";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("communities (postgres)", () => {
  let db: Db;
  let close: () => Promise<void>;
  const ids: Record<string, string> = {};
  const topics: Record<string, string> = {};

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
    for (const slug of ["gay", "lesbian", "bi", "trans"]) {
      const id = randomUUID();
      topics[slug] = id;
      await db.insert(circle).values({
        id,
        slug: `${slug}-topic`,
        name: { en: slug },
        description: { en: slug },
        visibility: "open",
        communityId: ids[slug],
      });
    }
  });

  async function newUser(over: Partial<typeof profile.$inferInsert> = {}) {
    const id = randomUUID();
    await db.insert(user).values({ id, name: "", email: `${id}@test.local` });
    await ensureProfile(db, id);
    await db
      .update(profile)
      .set({ handle: `u${id.slice(0, 8)}`, ...over })
      .where(eq(profile.userId, id));
    return id;
  }
  const member = (over: Partial<typeof profile.$inferInsert> = {}) =>
    newUser({ status: "approved", trustLevel: 2, ...over });
  async function actor(userId: string) {
    const [p] = await db.select().from(profile).where(eq(profile.userId, userId));
    return { userId, profile: p };
  }
  async function communitiesOf(userId: string) {
    const rows = await db
      .select({ slug: community.slug, role: communityMember.role })
      .from(communityMember)
      .innerJoin(community, eq(community.id, communityMember.communityId))
      .where(eq(communityMember.userId, userId));
    return rows.map((r) => r.slug).sort();
  }
  async function join(userId: string, slug: string, role: "member" | "moderator" = "member") {
    const [c] = await db.select().from(community).where(eq(community.slug, slug));
    await db.insert(communityMember).values({ communityId: c.id, userId, kind: c.kind, role });
    await db.insert(circleMember).values({ circleId: topics[slug], userId, status: "active" }).onConflictDoNothing();
  }
  const answers = {
    why: "I want a safe community to talk with.",
    lookingFor: "Friends and honest conversations.",
    guidelines: "Be kind and respect everyone's privacy.",
  };

  it("seeds five communities: three orientation, two open", async () => {
    const rows = await db.select({ slug: community.slug, kind: community.kind }).from(community);
    expect(
      rows
        .filter((r) => r.kind === "orientation")
        .map((r) => r.slug)
        .sort(),
    ).toEqual(["bi", "gay", "lesbian"]);
    expect(
      rows
        .filter((r) => r.kind === "open")
        .map((r) => r.slug)
        .sort(),
    ).toEqual(["queer", "trans"]);
  });

  it("an invite code puts a new member straight into its community (and its topics)", async () => {
    const inviter = await member();
    await join(inviter, "lesbian");
    const created = await createInvite(db, { inviterId: inviter, communityId: ids.lesbian });
    expect(created.ok).toBe(true);
    const joiner = await newUser({ handle: null });
    const res = await redeemInvite(db, {
      userId: joiner,
      code: (created as { code: string }).code,
      handle: "new_one",
      ageConfirmed: true,
    });
    expect(res).toEqual({ ok: true });
    expect(await communitiesOf(joiner)).toEqual(["lesbian"]);
    const [m] = await db.select().from(communityMember).where(eq(communityMember.userId, joiner));
    expect(m.invitedBy).toBe(inviter);
    const [cm] = await db.select().from(circleMember).where(eq(circleMember.userId, joiner));
    expect(cm).toMatchObject({ circleId: topics.lesbian, status: "active" });
  });

  it("members can only invite to their own communities; community-less codes are admin-only", async () => {
    const m = await member();
    await join(m, "gay");
    expect(await createInvite(db, { inviterId: m, communityId: ids.lesbian })).toEqual({
      ok: false,
      error: "not-allowed",
    });
    expect(await createInvite(db, { inviterId: m })).toEqual({ ok: false, error: "not-allowed" });
    expect((await createInvite(db, { inviterId: m, communityId: ids.gay })).ok).toBe(true);
    const newbie = await member({ trustLevel: 0 });
    await join(newbie, "gay");
    expect(await createInvite(db, { inviterId: newbie, communityId: ids.gay })).toEqual({
      ok: false,
      error: "not-allowed",
    });
    const admin = await member({ role: "admin", trustLevel: 3 });
    expect((await createInvite(db, { inviterId: admin, communityId: ids.lesbian })).ok).toBe(true);
    expect((await createInvite(db, { inviterId: admin })).ok).toBe(true);
  });

  it("a code stops working once its inviter leaves that community", async () => {
    const inviter = await member();
    await join(inviter, "trans");
    const { code } = (await createInvite(db, { inviterId: inviter, communityId: ids.trans })) as { code: string };
    await db.delete(communityMember).where(eq(communityMember.userId, inviter));
    const m = await member();
    expect(await redeemCommunityInvite(db, await actor(m), code)).toEqual({ ok: false, error: "invalid-invite" });
  });

  it("orientation communities are one per person; open ones combine", async () => {
    const admin = await member({ role: "admin", trustLevel: 3 });
    const code = async (slug: string) =>
      ((await createInvite(db, { inviterId: admin, communityId: ids[slug] })) as { code: string }).code;
    const m = await member();
    await join(m, "gay");
    const a = await actor(m);
    expect(await redeemCommunityInvite(db, a, await code("lesbian"))).toEqual({
      ok: false,
      error: "orientation-taken",
    });
    expect(await redeemCommunityInvite(db, a, await code("trans"))).toEqual({ ok: true, slug: "trans" });
    expect(await redeemCommunityInvite(db, a, await code("trans"))).toEqual({ ok: false, error: "already-member" });
    expect(await communitiesOf(m)).toEqual(["gay", "trans"]);
    // The database enforces it too.
    await expect(
      db.insert(communityMember).values({ communityId: ids.bi, userId: m, kind: "orientation" }),
    ).rejects.toThrow();
  });

  it("applications are decided by that community's moderators or admins; answers are deleted", async () => {
    const applicant = await member();
    const modGay = await member();
    await join(modGay, "gay", "moderator");
    const modLes = await member();
    await join(modLes, "lesbian", "moderator");

    expect(await applyToCommunity(db, await actor(applicant), { communityId: ids.lesbian, answer: "short" })).toEqual({
      ok: false,
      error: "invalid-answer",
    });
    expect(
      await applyToCommunity(db, await actor(applicant), {
        communityId: ids.lesbian,
        answer: "I am a lesbian living in Berlin.",
      }),
    ).toEqual({ ok: true });
    expect(
      await applyToCommunity(db, await actor(applicant), {
        communityId: ids.lesbian,
        answer: "Applying a second time here.",
      }),
    ).toEqual({ ok: false, error: "already-applied" });
    const [app] = await listCommunityApplications(db, { communityIds: [ids.lesbian] });
    expect(app.answer).toContain("Berlin");
    expect(await listCommunityApplications(db, { communityIds: [ids.gay] })).toEqual([]);

    expect(
      await decideCommunityApplication(db, await actor(modGay), { applicationId: app.id, decision: "approved" }),
    ).toEqual({
      ok: false,
      error: "forbidden",
    });
    expect(
      await decideCommunityApplication(db, await actor(modLes), { applicationId: app.id, decision: "approved" }),
    ).toEqual({
      ok: true,
    });
    expect(await communitiesOf(applicant)).toEqual(["lesbian"]);
    const [row] = await db.select().from(communityApplication).where(eq(communityApplication.id, app.id));
    expect(row).toMatchObject({ status: "approved", answer: null, reviewerId: modLes });
  });

  it("asking to join a second orientation community is a switch: approval leaves the old one", async () => {
    const m = await member();
    await join(m, "gay");
    const a = await actor(m);
    expect(await applyToCommunity(db, a, { communityId: ids.bi, answer: "I've realised I'm bi, not gay." })).toEqual({
      ok: true,
    });
    expect(
      await applyToCommunity(db, a, { communityId: ids.lesbian, answer: "Trying another one meanwhile." }),
    ).toEqual({
      ok: false,
      error: "orientation-pending",
    });
    const view = await getCommunity(db, a, "lesbian");
    expect(view?.orientationConflict).toMatchObject({ slug: "bi", pending: true });

    const [app] = await db.select().from(communityApplication).where(eq(communityApplication.userId, m));
    expect(app.switchFromId).toBe(ids.gay);
    const admin = await member({ role: "admin", trustLevel: 3 });
    expect(
      await decideCommunityApplication(db, await actor(admin), { applicationId: app.id, decision: "approved" }),
    ).toEqual({
      ok: true,
    });
    expect(await communitiesOf(m)).toEqual(["bi"]);
    const left = await db
      .select()
      .from(circleMember)
      .where(and(eq(circleMember.userId, m), eq(circleMember.circleId, topics.gay)));
    expect(left).toEqual([]);
  });

  it("community topics are invisible to non-members, and the feed never leaks them", async () => {
    const author = await member();
    await join(author, "lesbian");
    const postId = randomUUID();
    await db
      .insert(post)
      .values({ id: postId, circleId: topics.lesbian, authorId: author, title: "Hi", body: "Members only" });

    const outsider = await member();
    expect(await loadPost(db, await actor(outsider), postId)).toBeNull();
    // Even with a stray circle membership row, the feed checks community membership.
    await db.insert(circleMember).values({ circleId: topics.lesbian, userId: outsider, status: "active" });
    expect(await listFeed(db, outsider)).toEqual([]);

    const insider = await member();
    await join(insider, "lesbian");
    expect((await loadPost(db, await actor(insider), postId))?.post.id).toBe(postId);
    expect((await listFeed(db, insider)).map((p) => p.id)).toEqual([postId]);
  });

  it("sign-up applications carry at most one orientation community, joined on approval", async () => {
    const u = await newUser({ handle: null });
    expect(
      await submitApplication(db, {
        userId: u,
        handle: "applicant",
        ageConfirmed: true,
        answers,
        communityIds: [ids.gay, ids.lesbian],
      }),
    ).toEqual({ ok: false, error: "invalid-communities" });
    expect(
      await submitApplication(db, { userId: u, handle: "applicant", ageConfirmed: true, answers, communityIds: [] }),
    ).toEqual({
      ok: false,
      error: "invalid-communities",
    });
    expect(
      await submitApplication(db, {
        userId: u,
        handle: "applicant",
        ageConfirmed: true,
        answers,
        communityIds: [ids.lesbian, ids.trans],
      }),
    ).toEqual({ ok: true });
    const admin = await member({ role: "admin", trustLevel: 3 });
    const [app] = await db.select().from(application).where(eq(application.userId, u));
    await decideApplication(db, { applicationId: app.id, reviewerId: admin, decision: "approved" });
    expect(await communitiesOf(u)).toEqual(["lesbian", "trans"]);
    const [after] = await db.select().from(application).where(eq(application.id, app.id));
    expect(after).toMatchObject({ answers: null, communityIds: null });
  });

  it("moderators are only shown to members; only admins appoint them", async () => {
    const mod = await member({ handle: "les_mod" });
    await join(mod, "lesbian");
    const outsider = await member();
    expect(
      await setCommunityModerator(db, await actor(outsider), {
        communityId: ids.lesbian,
        handle: "les_mod",
        moderator: true,
      }),
    ).toEqual({
      ok: false,
      error: "forbidden",
    });
    const admin = await member({ role: "admin", trustLevel: 3 });
    expect(
      await setCommunityModerator(db, await actor(admin), { communityId: ids.gay, handle: "les_mod", moderator: true }),
    ).toEqual({
      ok: false,
      error: "not-found",
    });
    expect(
      await setCommunityModerator(db, await actor(admin), {
        communityId: ids.lesbian,
        handle: "@les_mod",
        moderator: true,
      }),
    ).toEqual({
      ok: true,
    });
    // They also moderate the community's topics, so reports there reach them.
    const [topicRole] = await db
      .select({ role: circleMember.role })
      .from(circleMember)
      .where(and(eq(circleMember.userId, mod), eq(circleMember.circleId, topics.lesbian)));
    expect(topicRole.role).toBe("moderator");
    expect((await getCommunity(db, await actor(outsider), "lesbian"))?.moderators).toEqual([]);
    const insider = await member();
    await join(insider, "lesbian");
    expect((await getCommunity(db, await actor(insider), "lesbian"))?.moderators).toEqual(["les_mod"]);
  });
});
