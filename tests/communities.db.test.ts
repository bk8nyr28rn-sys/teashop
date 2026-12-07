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
  staffMfa,
  user,
} from "@/db/schema";
import {
  applyToCommunity,
  communityOverview,
  decideCommunityApplication,
  getCommunity,
  joinInterestCommunity,
  leaveInterestCommunity,
  listCommunityApplications,
  moderatesAnything,
  moderatedCommunityIds,
  redeemCommunityInvite,
  setCommunityModerator,
} from "@/lib/communities";
import { createReport, listFeed, loadCircle, loadPost, resolveReport } from "@/lib/community";
import { listNotifications, markAllRead, openNotification, unreadCount } from "@/lib/notifications";
import { createInvite, decideApplication, ensureProfile, redeemInvite, submitApplication } from "@/lib/membership";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("communities (postgres)", () => {
  let db: Db;
  let close: () => Promise<void>;
  const ids: Record<string, string> = {};
  const paths: Record<string, string> = {};
  const topics: Record<string, string> = {};

  beforeAll(async () => {
    const conn = createDb(url!);
    db = conn.db;
    close = () => conn.client.end();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const c of await db.select().from(community)) {
      ids[c.slug] = c.id;
      paths[c.slug] = c.path;
    }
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
  // Members here already agreed to us processing their LGBTQ community choice (unless a test says otherwise).
  const member = (over: Partial<typeof profile.$inferInsert> = {}) =>
    newUser({ status: "approved", trustLevel: 2, sensitiveConsentAt: new Date(), ...over });
  async function actor(userId: string) {
    const [p] = await db.select().from(profile).where(eq(profile.userId, userId));
    return { userId, profile: p, staffMfa: "ok" as const };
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

  it("seeds the five LGBTQ communities (in that order) and some interest communities", async () => {
    const rows = await db
      .select({ slug: community.slug, kind: community.kind })
      .from(community)
      .orderBy(community.sortOrder);
    expect(rows.filter((r) => r.kind === "identity").map((r) => r.slug)).toEqual(["lesbian", "gay", "bi", "queer"]);
    // Gender identity is its own axis: trans & non-binary sits beside the orientation communities.
    expect(rows.filter((r) => r.kind === "gender").map((r) => r.slug)).toEqual(["trans"]);
    // URLs never name an LGBTQ community: their paths are random; interest ones stay readable.
    for (const slug of ["lesbian", "gay", "bi", "trans", "queer"]) {
      expect(paths[slug]).toMatch(/^[0-9a-f]{10}$/);
      expect(await getCommunity(db, await actor(await member()), slug)).toBeNull();
    }
    expect(paths.books).toBe("books");
    expect(
      rows
        .filter((r) => r.kind === "interest")
        .map((r) => r.slug)
        .sort(),
    ).toEqual(["books", "film", "games", "music", "sports", "travel"]);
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
      sensitiveConsent: true,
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
    // Interest communities are free to join, so there are no codes for them.
    expect(await createInvite(db, { inviterId: admin, communityId: ids.books })).toEqual({
      ok: false,
      error: "not-allowed",
    });
  });

  it("a code stops working once its inviter leaves that community", async () => {
    const inviter = await member();
    await join(inviter, "trans");
    const { code } = (await createInvite(db, { inviterId: inviter, communityId: ids.trans })) as { code: string };
    await db.delete(communityMember).where(eq(communityMember.userId, inviter));
    const m = await member();
    expect(await redeemCommunityInvite(db, await actor(m), code)).toEqual({ ok: false, error: "invalid-invite" });
  });

  it("the five LGBTQ communities are one per person; interest communities are joined freely", async () => {
    const admin = await member({ role: "admin", trustLevel: 3 });
    const code = async (slug: string) =>
      ((await createInvite(db, { inviterId: admin, communityId: ids[slug] })) as { code: string }).code;
    const m = await member();
    await join(m, "gay");
    const a = await actor(m);
    for (const slug of ["lesbian", "queer"]) {
      expect(await redeemCommunityInvite(db, a, await code(slug))).toEqual({ ok: false, error: "identity-taken" });
    }
    expect(await redeemCommunityInvite(db, a, await code("gay"))).toEqual({ ok: false, error: "already-member" });
    expect(await joinInterestCommunity(db, a, ids.books)).toEqual({ ok: true });
    expect(await joinInterestCommunity(db, a, ids.games)).toEqual({ ok: true });
    expect(await joinInterestCommunity(db, a, ids.trans)).toEqual({ ok: false, error: "forbidden" });
    expect(await applyToCommunity(db, a, { communityId: ids.music, answer: "No need to apply here." })).toEqual({
      ok: false,
      error: "not-identity",
    });
    expect(await communitiesOf(m)).toEqual(["books", "games", "gay"]);
    expect(await leaveInterestCommunity(db, a, ids.books)).toEqual({ ok: true });
    expect(await leaveInterestCommunity(db, a, ids.gay)).toEqual({ ok: false, error: "forbidden" });
    expect(await communitiesOf(m)).toEqual(["games", "gay"]);
    // The database enforces the one-orientation rule too.
    await expect(
      db.insert(communityMember).values({ communityId: ids.lesbian, userId: m, kind: "identity" }),
    ).rejects.toThrow();
    // …but trans & non-binary is joined in addition (still by code or review, never freely).
    expect(await redeemCommunityInvite(db, a, await code("trans"))).toMatchObject({ ok: true, slug: "trans" });
    expect(await communitiesOf(m)).toEqual(["games", "gay", "trans"]);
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
    // The right moderator, but without two-step verification in this session: refused.
    expect(
      await decideCommunityApplication(
        db,
        { ...(await actor(modLes)), staffMfa: "setup" },
        { applicationId: app.id, decision: "approved" },
      ),
    ).toEqual({ ok: false, error: "forbidden" });
    expect(
      (await getCommunity(db, { ...(await actor(modLes)), staffMfa: "verify" }, paths.lesbian))?.moderatorPending,
    ).toBe(true);
    expect(
      await decideCommunityApplication(db, await actor(modLes), { applicationId: app.id, decision: "approved" }),
    ).toEqual({
      ok: true,
    });
    expect(await communitiesOf(applicant)).toEqual(["lesbian"]);
    const [row] = await db.select().from(communityApplication).where(eq(communityApplication.id, app.id));
    expect(row).toMatchObject({ status: "approved", answer: null, reviewerId: modLes });

    // The applicant gets a neutral notification that opens the community page; only they can open it.
    const [n] = await listNotifications(db, applicant);
    expect(n).toMatchObject({
      kind: "community-application",
      outcome: "approved",
      href: `/communities/${paths.lesbian}`,
    });
    expect(await unreadCount(db, applicant)).toBe(1);
    expect(await openNotification(db, modLes, n.id)).toBeNull();
    expect(await openNotification(db, applicant, n.id)).toBe(`/communities/${paths.lesbian}`);
    expect(await unreadCount(db, applicant)).toBe(0);
    await markAllRead(db, applicant);
    expect(await listNotifications(db, modLes)).toEqual([]);
  });

  it("asking to join a second LGBTQ community is a switch: approval leaves the old one", async () => {
    const m = await member();
    await join(m, "gay");
    const a = await actor(m);
    // They must confirm they understand the switch leaves their current community — the right one.
    expect(
      await applyToCommunity(db, a, {
        communityId: ids.bi,
        answer: "I've realised I'm bi, not gay.",
        confirmLeave: ids.lesbian,
      }),
    ).toEqual({ ok: false, error: "confirm-leave" });
    expect(await applyToCommunity(db, a, { communityId: ids.bi, answer: "I've realised I'm bi, not gay." })).toEqual({
      ok: false,
      error: "confirm-leave",
    });
    expect(
      await applyToCommunity(db, a, {
        communityId: ids.bi,
        answer: "I've realised I'm bi, not gay.",
        confirmLeave: ids.gay,
      }),
    ).toEqual({
      ok: true,
    });
    expect(
      await applyToCommunity(db, a, { communityId: ids.lesbian, answer: "Trying another one meanwhile." }),
    ).toEqual({
      ok: false,
      error: "identity-pending",
    });
    const view = await getCommunity(db, a, paths.lesbian);
    expect(view?.identityConflict).toMatchObject({ slug: "bi", pending: true });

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

  it("sign-up picks one orientation community and/or trans, joined on approval", async () => {
    const u = await newUser({ handle: null });
    expect(
      await submitApplication(db, {
        userId: u,
        handle: "applicant",
        ageConfirmed: true,
        sensitiveConsent: true,
        answers,
        communityIds: [ids.gay, ids.lesbian],
      }),
    ).toEqual({ ok: false, error: "invalid-communities" });
    expect(
      await submitApplication(db, {
        userId: u,
        handle: "applicant",
        ageConfirmed: true,
        sensitiveConsent: true,
        answers,
        communityIds: [],
      }),
    ).toEqual({
      ok: false,
      error: "invalid-communities",
    });
    expect(
      await submitApplication(db, {
        userId: u,
        handle: "applicant",
        ageConfirmed: true,
        sensitiveConsent: true,
        answers,
        communityIds: [ids.books],
      }),
    ).toEqual({ ok: false, error: "invalid-communities" });
    expect(
      await submitApplication(db, {
        userId: u,
        handle: "applicant",
        ageConfirmed: true,
        sensitiveConsent: true,
        answers,
        communityIds: [ids.trans, ids.books],
      }),
    ).toEqual({ ok: false, error: "invalid-communities" });
    expect(
      await submitApplication(db, {
        userId: u,
        handle: "applicant",
        ageConfirmed: true,
        sensitiveConsent: true,
        answers,
        communityIds: [ids.bi, ids.trans],
      }),
    ).toEqual({ ok: true });
    const admin = await member({ role: "admin", trustLevel: 3 });
    const [app] = await db.select().from(application).where(eq(application.userId, u));
    await decideApplication(db, { applicationId: app.id, reviewerId: admin, decision: "approved" });
    // A bi trans woman belongs in both.
    expect(await communitiesOf(u)).toEqual(["bi", "trans"]);

    // A straight trans person can join with only the trans community.
    const v = await newUser({ handle: null });
    expect(
      await submitApplication(db, {
        userId: v,
        handle: "applicant2",
        ageConfirmed: true,
        sensitiveConsent: true,
        answers,
        communityIds: [ids.trans],
      }),
    ).toEqual({ ok: true });
    const [after] = await db.select().from(application).where(eq(application.id, app.id));
    expect(after).toMatchObject({ answers: null, communityIds: null });
  });

  it("members who never consented are asked before joining or applying to an LGBTQ community", async () => {
    const admin = await member({ role: "admin", trustLevel: 3 });
    const m = await member({ sensitiveConsentAt: null });
    const a = await actor(m);
    const { code } = (await createInvite(db, { inviterId: admin, communityId: ids.trans })) as { code: string };
    expect(await redeemCommunityInvite(db, a, code)).toEqual({ ok: false, error: "consent-required" });
    expect(
      await applyToCommunity(db, a, { communityId: ids.bi, answer: "I'd like to join the bi community." }),
    ).toEqual({ ok: false, error: "consent-required" });
    // Interest communities need no such consent.
    expect(await joinInterestCommunity(db, a, ids.books)).toEqual({ ok: true });
    expect(await redeemCommunityInvite(db, a, code, { sensitiveConsent: true })).toMatchObject({ ok: true });
    const [p] = await db.select().from(profile).where(eq(profile.userId, m));
    expect(p.sensitiveConsentAt).not.toBeNull();
  });

  it("moderators (who need two-step verification) only reach their own community's queues", async () => {
    const plain = await member();
    await join(plain, "gay");
    expect(await moderatesAnything(db, plain)).toBe(false);
    const modGay = await member();
    await join(modGay, "gay", "moderator");
    expect(await moderatesAnything(db, modGay)).toBe(true);
    expect(await moderatedCommunityIds(db, modGay)).toEqual([ids.gay]);
    // A circle moderator alone also counts.
    const circleMod = await member();
    await db
      .insert(circleMember)
      .values({ circleId: topics.bi, userId: circleMod, status: "active", role: "moderator" });
    expect(await moderatesAnything(db, circleMod)).toBe(true);

    // A report in the lesbian topic is out of reach for the gay moderator.
    const author = await member();
    await join(author, "lesbian");
    const reporter = await member();
    await join(reporter, "lesbian");
    const postId = randomUUID();
    await db
      .insert(post)
      .values({ id: postId, circleId: topics.lesbian, authorId: author, title: "Hi", body: "Hello there" });
    expect(
      await createReport(db, await actor(reporter), { targetType: "post", targetId: postId, reason: "misgendering" }),
    ).toEqual({ ok: true });
    const [{ id: reportId }] = await db.execute<{ id: string }>(sql`select id from report limit 1`);
    const lesTopic = await loadCircle(db, await actor(modGay), { id: topics.lesbian });
    expect(lesTopic?.access.isModerator ?? false).toBe(false);
    expect(await resolveReport(db, await actor(modGay), { reportId, decision: "upheld" })).toEqual({
      ok: false,
      error: "forbidden",
    });
    const modLes = await member();
    await join(modLes, "lesbian", "moderator");
    await db
      .update(circleMember)
      .set({ role: "moderator" })
      .where(and(eq(circleMember.circleId, topics.lesbian), eq(circleMember.userId, modLes)));
    expect(await resolveReport(db, await actor(modLes), { reportId, decision: "dismissed" })).toEqual({ ok: true });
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
    expect((await getCommunity(db, await actor(outsider), paths.lesbian))?.moderators).toEqual([]);
    const insider = await member();
    await join(insider, "lesbian");
    expect((await getCommunity(db, await actor(insider), paths.lesbian))?.moderators).toEqual(["les_mod"]);

    // The admin console says whether a moderator has turned on two-step sign-in yet.
    const modsOf = async () => (await communityOverview(db)).find((c) => c.id === ids.lesbian)?.moderators;
    expect(await modsOf()).toEqual([{ handle: "les_mod", mfaReady: false }]);
    await db.insert(staffMfa).values({ userId: mod, secretEnc: "x", enabledAt: null });
    expect(await modsOf()).toEqual([{ handle: "les_mod", mfaReady: false }]); // set up but not confirmed
    await db.update(staffMfa).set({ enabledAt: new Date() }).where(eq(staffMfa.userId, mod));
    expect(await modsOf()).toEqual([{ handle: "les_mod", mfaReady: true }]);
  });
});
