import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, gt, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "@/db";
import {
  auditLog,
  circle,
  circleMember,
  community,
  communityApplication,
  communityMember,
  invite,
  post,
  profile,
  staffMfa,
} from "@/db/schema";
import { notBlockedBetween } from "./blocking";
import { isUniqueViolation } from "./db-errors";
import { normalizeInviteCode } from "./invite-code";
import { notify } from "./notifications";
import { canEnterMemberArea, type SecondFactor, type Viewer } from "./permissions";

/**
 * Communities: members-only spaces above circles, of two kinds.
 * - identity (the LGBTQ letters): one per person. An invite code puts the
 *   redeemer straight in; without one, members apply and the community's
 *   moderators (or an admin) decide. Asking for a second identity community is
 *   a "switch" that leaves the old one when approved.
 * - interest (books, sport, games…): join and leave freely, any number.
 * Who is in a community is only visible to fellow members, its moderators and admins.
 */

/** `staffMfa` is the session's second factor: moderators act only once it is "ok". */
export type Actor = { userId: string; profile: Viewer; staffMfa?: SecondFactor };
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type DbOrTx = Db | Tx;

export const COMMUNITY_ANSWER_MIN = 10;
export const COMMUNITY_ANSWER_MAX = 1000;

export type CommunityError =
  | "forbidden"
  | "not-identity"
  | "not-found"
  | "already-member"
  | "already-applied"
  | "identity-taken"
  | "identity-pending"
  | "invalid-answer"
  | "invalid-invite"
  | "self-review"
  | "confirm-leave"
  | "consent-required";

type Fail = { ok: false; error: CommunityError };
export type CommunityResult<T = object> = ({ ok: true } & T) | Fail;
const fail = (error: CommunityError): Fail => ({ ok: false, error });

const isAdmin = (a: Actor) => canEnterMemberArea(a.profile) && a.profile.role === "admin";

/* ------------------------------- Reading -------------------------------- */

export async function listCommunities(db: Db, userId: string) {
  const pending = db
    .select({ communityId: communityApplication.communityId })
    .from(communityApplication)
    .where(and(eq(communityApplication.userId, userId), eq(communityApplication.status, "pending")));
  const rows = await db
    .select({ community, role: communityMember.role })
    .from(community)
    .leftJoin(communityMember, and(eq(communityMember.communityId, community.id), eq(communityMember.userId, userId)))
    // Closed communities disappear for members (admins manage them in the console).
    .where(isNull(community.archivedAt))
    .orderBy(asc(community.sortOrder), asc(community.createdAt));
  const pendingIds = new Set((await pending).map((p) => p.communityId));
  return rows.map((r) => ({ ...r.community, role: r.role, pending: pendingIds.has(r.community.id) }));
}

export async function membershipIn(db: DbOrTx, communityId: string, userId: string) {
  const [m] = await db
    .select({ role: communityMember.role })
    .from(communityMember)
    .where(and(eq(communityMember.communityId, communityId), eq(communityMember.userId, userId)));
  return m ?? null;
}

/**
 * LGBTQ communities (orientation + gender identity) are protected: joined only
 * by invite code or a reviewed application, and membership stays private.
 * Only orientation ("identity") communities are limited to one per person.
 */
export const isProtectedKind = (kind: string) => kind === "identity" || kind === "gender";

/**
 * Joining an LGBTQ community reveals sexual orientation or gender identity, so
 * it needs explicit consent: recorded the first time it's given, asked for until then.
 */
async function hasSensitiveConsent(db: DbOrTx, userId: string, givenNow?: boolean): Promise<boolean> {
  const [p] = await db.select({ at: profile.sensitiveConsentAt }).from(profile).where(eq(profile.userId, userId));
  if (p?.at) return true;
  if (!givenNow) return false;
  await db.update(profile).set({ sensitiveConsentAt: new Date() }).where(eq(profile.userId, userId));
  return true;
}

/** The user's orientation community, and any pending application to one. */
async function identityOf(db: DbOrTx, userId: string) {
  const [member] = await db
    .select({ communityId: communityMember.communityId })
    .from(communityMember)
    .where(and(eq(communityMember.userId, userId), eq(communityMember.kind, "identity")));
  const [pending] = await db
    .select({ communityId: communityApplication.communityId })
    .from(communityApplication)
    .innerJoin(community, eq(community.id, communityApplication.communityId))
    .where(
      and(
        eq(communityApplication.userId, userId),
        eq(communityApplication.status, "pending"),
        eq(community.kind, "identity"),
      ),
    );
  return { member: member?.communityId ?? null, pending: pending?.communityId ?? null };
}

/** Community page data for one viewer. Moderators' handles are only returned to members. */
/** Looked up by URL path (random for LGBTQ communities, so URLs don't reveal which one). */
export async function getCommunity(db: Db, actor: Actor, path: string) {
  const [c] = await db.select().from(community).where(eq(community.path, path));
  if (!c || (c.archivedAt && !isAdmin(actor))) return null;
  const m = await membershipIn(db, c.id, actor.userId);
  const [app] = await db
    .select({ id: communityApplication.id, switchFromId: communityApplication.switchFromId })
    .from(communityApplication)
    .where(
      and(
        eq(communityApplication.userId, actor.userId),
        eq(communityApplication.communityId, c.id),
        eq(communityApplication.status, "pending"),
      ),
    );
  const o = c.kind === "identity" ? await identityOf(db, actor.userId) : { member: null, pending: null };
  // A pending identity application blocks everything else, so it wins over the current one.
  const otherId = [o.pending, o.member].find((id) => id && id !== c.id) ?? null;
  const [other] = otherId
    ? await db
        .select({ id: community.id, slug: community.slug, name: community.name })
        .from(community)
        .where(eq(community.id, otherId))
    : [];
  const canSee = !!m || isAdmin(actor);
  return {
    community: c,
    role: m?.role ?? null,
    // Moderator powers need two-step verification in this session (admins passed theirs to be admins).
    isModerator: (m?.role === "moderator" && actor.staffMfa === "ok") || isAdmin(actor),
    /** A moderator who still has to verify: the page asks them to, instead of showing the queue. */
    moderatorPending: m?.role === "moderator" && actor.staffMfa !== "ok" && !isAdmin(actor),
    canSee,
    pendingApplication: app ?? null,
    /** Another identity community this person is in (they may ask to switch) or has applied to (they must wait). */
    identityConflict: other ? { ...other, pending: o.pending === other.id } : null,
    moderators: canSee ? await listCommunityModerators(db, c.id) : [],
  };
}

export async function listCommunityModerators(db: Db, communityId: string) {
  const rows = await db
    .select({ handle: profile.handle })
    .from(communityMember)
    .innerJoin(profile, eq(profile.userId, communityMember.userId))
    .where(and(eq(communityMember.communityId, communityId), eq(communityMember.role, "moderator")))
    .orderBy(asc(profile.handle));
  return rows.map((r) => r.handle).filter((h): h is string => !!h);
}

/** Topics (circles) inside a community. */
export async function listCommunityCircles(db: Db, communityId: string) {
  return db.select().from(circle).where(eq(circle.communityId, communityId)).orderBy(asc(circle.createdAt));
}

/** Latest posts across a community's topics. Callers must check membership first. */
export async function listCommunityPosts(db: Db, communityId: string, viewerId: string, limit = 30) {
  return db
    .select({
      id: post.id,
      title: post.title,
      createdAt: post.createdAt,
      authorHandle: profile.handle,
      authorPronouns: profile.pronouns,
      circleSlug: circle.slug,
      circleName: circle.name,
      comments: sql<number>`(select count(*)::int from comment c where c.post_id = ${post.id} and c.removed_at is null)`,
    })
    .from(post)
    .innerJoin(circle, eq(circle.id, post.circleId))
    .innerJoin(profile, eq(profile.userId, post.authorId))
    .where(and(eq(circle.communityId, communityId), isNull(post.removedAt), notBlockedBetween(viewerId, post.authorId)))
    .orderBy(desc(post.createdAt))
    .limit(limit);
}

/* ------------------------------ Membership ------------------------------ */

/**
 * Adds a member and joins them to the community's open topics so they show in
 * their feed. A second identity community violates
 * `community_member_one_identity` and throws: callers run this inside a
 * transaction and map that error.
 */
export async function joinCommunityTx(
  tx: Tx,
  input: { communityId: string; userId: string; invitedBy?: string | null },
): Promise<void> {
  const [c] = await tx.select({ kind: community.kind }).from(community).where(eq(community.id, input.communityId));
  if (!c) throw new Error(`Unknown community ${input.communityId}`);
  await tx
    .insert(communityMember)
    .values({ communityId: input.communityId, userId: input.userId, kind: c.kind, invitedBy: input.invitedBy ?? null })
    .onConflictDoNothing({ target: [communityMember.communityId, communityMember.userId] });
  const topics = await tx
    .select({ id: circle.id })
    .from(circle)
    .where(and(eq(circle.communityId, input.communityId), eq(circle.visibility, "open")));
  if (topics.length) {
    await tx
      .insert(circleMember)
      .values(topics.map((t) => ({ circleId: t.id, userId: input.userId, status: "active" as const })))
      .onConflictDoNothing();
  }
}

/** Leaves a community and its topics (circle bans stay). */
async function leaveCommunityTx(tx: Tx, communityId: string, userId: string): Promise<void> {
  await tx
    .delete(communityMember)
    .where(and(eq(communityMember.communityId, communityId), eq(communityMember.userId, userId)));
  const topics = tx.select({ id: circle.id }).from(circle).where(eq(circle.communityId, communityId));
  await tx
    .delete(circleMember)
    .where(
      and(eq(circleMember.userId, userId), ne(circleMember.status, "banned"), inArray(circleMember.circleId, topics)),
    );
}

/* ----------------------- Consent for sensitive data ---------------------- */

/** Is this person in an LGBTQ community without having consented (joined before consent was asked)? */
export async function needsSensitiveConsent(db: Db, userId: string): Promise<boolean> {
  const [p] = await db.select({ at: profile.sensitiveConsentAt }).from(profile).where(eq(profile.userId, userId));
  if (!p || p.at) return false;
  const [m] = await db
    .select({ one: sql<number>`1` })
    .from(communityMember)
    .where(and(eq(communityMember.userId, userId), inArray(communityMember.kind, ["identity", "gender"])))
    .limit(1);
  return !!m;
}

/** They agree that we process their LGBTQ community choice. */
export async function giveSensitiveConsent(db: Db, userId: string) {
  await db.update(profile).set({ sensitiveConsentAt: new Date() }).where(eq(profile.userId, userId));
}

/**
 * Withdrawing consent: they leave every LGBTQ community (and its topics),
 * pending applications to them are withdrawn with their texts deleted, and
 * the consent record is cleared. Interest communities are untouched.
 */
export async function withdrawSensitiveConsent(db: Db, userId: string) {
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ communityId: communityMember.communityId })
      .from(communityMember)
      .where(and(eq(communityMember.userId, userId), inArray(communityMember.kind, ["identity", "gender"])));
    for (const r of rows) await leaveCommunityTx(tx, r.communityId, userId);
    const protectedIds = tx
      .select({ id: community.id })
      .from(community)
      .where(inArray(community.kind, ["identity", "gender"]));
    await tx
      .update(communityApplication)
      .set({ status: "withdrawn", answer: null, decidedAt: new Date() })
      .where(
        and(
          eq(communityApplication.userId, userId),
          eq(communityApplication.status, "pending"),
          inArray(communityApplication.communityId, protectedIds),
        ),
      );
    await tx.update(profile).set({ sensitiveConsentAt: null }).where(eq(profile.userId, userId));
  });
}

/** The LGBTQ communities someone is in (to show them what consent covers). */
export async function protectedCommunitiesOf(db: Db, userId: string) {
  return db
    .select({ id: community.id, name: community.name })
    .from(communityMember)
    .innerJoin(community, eq(community.id, communityMember.communityId))
    .where(and(eq(communityMember.userId, userId), inArray(communityMember.kind, ["identity", "gender"])));
}

/** Interest communities: anyone approved can join, no review. */
export async function joinInterestCommunity(db: Db, actor: Actor, communityId: string): Promise<CommunityResult> {
  if (!canEnterMemberArea(actor.profile)) return fail("forbidden");
  const [c] = await db
    .select({ kind: community.kind, archivedAt: community.archivedAt })
    .from(community)
    .where(eq(community.id, communityId));
  if (!c || c.archivedAt) return fail("not-found");
  if (c.kind !== "interest") return fail("forbidden");
  await db.transaction((tx) => joinCommunityTx(tx, { communityId, userId: actor.userId }));
  return { ok: true };
}

/** Leave an interest community (identity communities change only through a reviewed switch). */
export async function leaveInterestCommunity(db: Db, actor: Actor, communityId: string): Promise<CommunityResult> {
  const [c] = await db.select({ kind: community.kind }).from(community).where(eq(community.id, communityId));
  if (!c) return fail("not-found");
  if (c.kind !== "interest") return fail("forbidden");
  await db.transaction((tx) => leaveCommunityTx(tx, communityId, actor.userId));
  return { ok: true };
}

/** An existing member uses an invite code to enter that code's community. */
export async function redeemCommunityInvite(
  db: Db,
  actor: Actor,
  codeInput: string,
  opts: { sensitiveConsent?: boolean } = {},
): Promise<CommunityResult<{ slug: string; path: string }>> {
  if (!canEnterMemberArea(actor.profile)) return fail("forbidden");
  const code = normalizeInviteCode(codeInput);
  if (!code) return fail("invalid-invite");
  try {
    return await db.transaction(async (tx) => {
      const [target] = await tx
        .select({ id: community.id, slug: community.slug, path: community.path, kind: community.kind })
        .from(invite)
        .innerJoin(community, eq(community.id, invite.communityId))
        .where(eq(invite.code, code));
      // Codes only exist for LGBTQ communities; interest ones are free to join.
      if (!target || !isProtectedKind(target.kind)) return fail("invalid-invite");
      if (await membershipIn(tx, target.id, actor.userId)) return fail("already-member");
      if (target.kind === "identity") {
        const o = await identityOf(tx, actor.userId);
        if (o.member) return fail("identity-taken");
        if (o.pending && o.pending !== target.id) return fail("identity-pending");
      }
      if (!(await hasSensitiveConsent(tx, actor.userId, opts.sensitiveConsent))) return fail("consent-required");
      const used = await consumeInvite(tx, code, actor.userId);
      if (!used) return fail("invalid-invite");
      await tx
        .update(communityApplication)
        .set({ status: "withdrawn", answer: null, decidedAt: new Date() })
        .where(
          and(
            eq(communityApplication.userId, actor.userId),
            eq(communityApplication.communityId, target.id),
            eq(communityApplication.status, "pending"),
          ),
        );
      await joinCommunityTx(tx, { communityId: target.id, userId: actor.userId, invitedBy: used.inviterId });
      await audit(tx, actor.userId, "community.invite-redeemed", target.id);
      return { ok: true as const, slug: target.slug, path: target.path };
    });
  } catch (e) {
    if (isUniqueViolation(e, "community_member_one_identity")) return fail("identity-taken");
    throw e;
  }
}

/**
 * Atomically uses one redemption of a valid code. The inviter must still be
 * approved, and (unless an admin) still be in the code's community.
 * Shared with sign-up (`redeemInvite`).
 */
export async function consumeInvite(tx: Tx, code: string, redeemerId: string) {
  const [used] = await tx
    .update(invite)
    .set({ uses: sql`${invite.uses} + 1` })
    .where(
      and(
        eq(invite.code, code),
        isNull(invite.revokedAt),
        gt(invite.expiresAt, new Date()),
        lt(invite.uses, invite.maxUses),
        sql`${invite.inviterId} <> ${redeemerId}`,
        sql`exists (select 1 from ${profile} p where p.user_id = ${invite.inviterId} and p.status = 'approved')`,
        sql`(${invite.communityId} is null
          or exists (select 1 from ${profile} p where p.user_id = ${invite.inviterId} and p.role = 'admin')
          or exists (select 1 from ${communityMember} m where m.community_id = ${invite.communityId} and m.user_id = ${invite.inviterId}))`,
      ),
    )
    .returning({ inviterId: invite.inviterId, communityId: invite.communityId });
  return used ?? null;
}

/**
 * Apply to a community. For an identity community while already in
 * another one, this is a switch request (the old one is left on approval).
 */
export async function applyToCommunity(
  db: Db,
  actor: Actor,
  /** `confirmLeave`: id of the community they agreed to leave (must be the one they're in now). */
  input: { communityId: string; answer: string; confirmLeave?: string; sensitiveConsent?: boolean },
): Promise<CommunityResult> {
  if (!canEnterMemberArea(actor.profile)) return fail("forbidden");
  const answer = input.answer.trim();
  if (answer.length < COMMUNITY_ANSWER_MIN || answer.length > COMMUNITY_ANSWER_MAX) return fail("invalid-answer");
  const [c] = await db.select().from(community).where(eq(community.id, input.communityId));
  if (!c) return fail("not-found");
  if (!isProtectedKind(c.kind)) return fail("not-identity");
  if (await membershipIn(db, c.id, actor.userId)) return fail("already-member");
  let switchFromId: string | null = null;
  if (c.kind === "identity") {
    const o = await identityOf(db, actor.userId);
    if (o.pending && o.pending !== c.id) return fail("identity-pending");
    switchFromId = o.member;
    // A switch leaves the current LGBTQ community on approval: they must say they understand.
    // Checked against the community they're actually in now, in case it changed since the page loaded.
    if (switchFromId && input.confirmLeave !== switchFromId) return fail("confirm-leave");
  }
  if (!(await hasSensitiveConsent(db, actor.userId, input.sensitiveConsent))) return fail("consent-required");
  try {
    await db.insert(communityApplication).values({
      id: randomUUID(),
      userId: actor.userId,
      communityId: c.id,
      answer,
      switchFromId,
    });
  } catch (e) {
    if (isUniqueViolation(e, "community_application_one_pending")) return fail("already-applied");
    throw e;
  }
  return { ok: true };
}

/** Moderators of that community, or admins, approve or decline. The answer is deleted either way. */
export async function decideCommunityApplication(
  db: Db,
  actor: Actor,
  input: { applicationId: string; decision: "approved" | "rejected" },
): Promise<CommunityResult> {
  try {
    return await db.transaction(async (tx) => {
      const [app] = await tx
        .select()
        .from(communityApplication)
        .where(and(eq(communityApplication.id, input.applicationId), eq(communityApplication.status, "pending")))
        .for("update");
      if (!app) return fail("not-found");
      if (app.userId === actor.userId) return fail("self-review");
      const mine = await membershipIn(tx, app.communityId, actor.userId);
      if (
        !isAdmin(actor) &&
        !(canEnterMemberArea(actor.profile) && mine?.role === "moderator" && actor.staffMfa === "ok")
      )
        return fail("forbidden");

      await tx
        .update(communityApplication)
        .set({ status: input.decision, reviewerId: actor.userId, decidedAt: new Date(), answer: null })
        .where(eq(communityApplication.id, app.id));
      if (input.decision === "approved") {
        if (app.switchFromId) await leaveCommunityTx(tx, app.switchFromId, app.userId);
        await joinCommunityTx(tx, { communityId: app.communityId, userId: app.userId });
      }
      const [target] = await tx
        .select({ path: community.path })
        .from(community)
        .where(eq(community.id, app.communityId));
      await notify(tx, {
        userId: app.userId,
        kind: "community-application",
        outcome: input.decision,
        href: `/communities/${target?.path ?? ""}`,
      });
      await audit(tx, actor.userId, `community.application-${input.decision}`, app.communityId, {
        applicationId: app.id,
        switchFromId: app.switchFromId,
      });
      return { ok: true as const };
    });
  } catch (e) {
    // They joined another identity community (e.g. by invite) while waiting.
    if (isUniqueViolation(e, "community_member_one_identity")) return fail("identity-taken");
    throw e;
  }
}

/** Pending applications for the given communities (or all, for admins), oldest first. */
export async function listCommunityApplications(db: Db, scope: { communityIds: string[] } | "all", limit = 50) {
  if (scope !== "all" && scope.communityIds.length === 0) return [];
  const from = alias(community, "switch_from");
  return db
    .select({
      id: communityApplication.id,
      answer: communityApplication.answer,
      createdAt: communityApplication.createdAt,
      handle: profile.handle,
      communityId: community.id,
      communityName: community.name,
      switchFromName: from.name,
    })
    .from(communityApplication)
    .innerJoin(community, eq(community.id, communityApplication.communityId))
    .innerJoin(profile, eq(profile.userId, communityApplication.userId))
    .leftJoin(from, eq(from.id, communityApplication.switchFromId))
    .where(
      and(
        eq(communityApplication.status, "pending"),
        scope === "all" ? undefined : inArray(communityApplication.communityId, scope.communityIds),
      ),
    )
    .orderBy(asc(communityApplication.createdAt))
    .limit(limit);
}

/** Communities this person moderates. */
/** A community's slug (for links and its flag), or null. */
export async function communitySlug(db: Db, communityId: string | null): Promise<string | null> {
  if (!communityId) return null;
  const [row] = await db.select({ slug: community.slug }).from(community).where(eq(community.id, communityId));
  return row?.slug ?? null;
}

/**
 * Whether the person moderates any community or circle. Moderators read
 * applications and reports, so they need the same second factor as staff.
 */
export async function moderatesAnything(db: Db, userId: string): Promise<boolean> {
  const [inCommunity] = await db
    .select({ one: sql<number>`1` })
    .from(communityMember)
    .where(and(eq(communityMember.userId, userId), eq(communityMember.role, "moderator")))
    .limit(1);
  if (inCommunity) return true;
  const [inCircle] = await db
    .select({ one: sql<number>`1` })
    .from(circleMember)
    .where(and(eq(circleMember.userId, userId), eq(circleMember.role, "moderator"), eq(circleMember.status, "active")))
    .limit(1);
  return !!inCircle;
}

export async function moderatedCommunityIds(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .select({ id: communityMember.communityId })
    .from(communityMember)
    .where(and(eq(communityMember.userId, userId), eq(communityMember.role, "moderator")));
  return rows.map((r) => r.id);
}

/* --------------------------------- Admin --------------------------------- */

/** Member counts per community (numbers only) and moderators, for the admin console. */
export async function communityOverview(db: Db) {
  const counts = await db
    .select({ id: communityMember.communityId, members: count() })
    .from(communityMember)
    .groupBy(communityMember.communityId);
  const pending = await db
    .select({ id: communityApplication.communityId, n: count() })
    .from(communityApplication)
    .where(eq(communityApplication.status, "pending"))
    .groupBy(communityApplication.communityId);
  const list = await db.select().from(community).orderBy(asc(community.sortOrder));
  return Promise.all(
    list.map(async (c) => ({
      ...c,
      members: counts.find((x) => x.id === c.id)?.members ?? 0,
      pending: pending.find((x) => x.id === c.id)?.n ?? 0,
      moderators: await listModeratorsForAdmin(db, c.id),
    })),
  );
}

/**
 * Moderators with whether they turned on two-step sign-in. Until they do, they can
 * read the community but not moderate it, so the admin console says so.
 */
async function listModeratorsForAdmin(db: Db, communityId: string) {
  const rows = await db
    .select({ handle: profile.handle, mfaEnabledAt: staffMfa.enabledAt })
    .from(communityMember)
    .innerJoin(profile, eq(profile.userId, communityMember.userId))
    .leftJoin(staffMfa, eq(staffMfa.userId, communityMember.userId))
    .where(and(eq(communityMember.communityId, communityId), eq(communityMember.role, "moderator")))
    .orderBy(asc(profile.handle));
  return rows.flatMap((r) => (r.handle ? [{ handle: r.handle, mfaReady: r.mfaEnabledAt !== null }] : []));
}

/** Admins appoint or remove a community moderator; they must already be a member. */
export async function setCommunityModerator(
  db: Db,
  actor: Actor,
  input: { communityId: string; handle: string; moderator: boolean },
): Promise<CommunityResult> {
  if (!isAdmin(actor)) return fail("forbidden");
  const [target] = await db
    .select({ userId: profile.userId })
    .from(profile)
    .where(eq(profile.handle, input.handle.trim().replace(/^@/, "").toLowerCase()));
  if (!target) return fail("not-found");
  const rows = await db
    .update(communityMember)
    .set({ role: input.moderator ? "moderator" : "member" })
    .where(and(eq(communityMember.communityId, input.communityId), eq(communityMember.userId, target.userId)))
    .returning({ userId: communityMember.userId });
  if (!rows.length) return fail("not-found");
  // Community moderators also moderate every topic inside it, so reports there reach them.
  const topics = await db.select({ id: circle.id }).from(circle).where(eq(circle.communityId, input.communityId));
  if (topics.length) {
    await db
      .insert(circleMember)
      .values(
        topics.map((t) => ({
          circleId: t.id,
          userId: target.userId,
          role: input.moderator ? ("moderator" as const) : ("member" as const),
          status: "active" as const,
        })),
      )
      .onConflictDoUpdate({ target: [circleMember.circleId, circleMember.userId], set: { role: sql`excluded.role` } });
  }
  await audit(
    db,
    actor.userId,
    input.moderator ? "community.moderator-added" : "community.moderator-removed",
    input.communityId,
    {
      userId: target.userId,
    },
  );
  return { ok: true };
}

async function audit(db: DbOrTx, actorId: string, action: string, communityId: string, meta?: Record<string, unknown>) {
  await db
    .insert(auditLog)
    .values({ id: randomUUID(), actorId, action, targetType: "community", targetId: communityId, meta });
}
