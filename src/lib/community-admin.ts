import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, ilike, isNull, max, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import {
  auditLog,
  circle,
  circleMember,
  community,
  communityMember,
  communityProposal,
  profile,
  type LocalizedText,
} from "@/db/schema";
import { joinCommunityTx } from "./communities";
import { isUniqueViolation } from "./db-errors";
import { notify } from "./notifications";
import { can, canEnterMemberArea, type Viewer } from "./permissions";

/**
 * Managing communities: members propose new interest communities, admins
 * approve them (the proposer becomes moderator), create or edit communities
 * and close interest ones. The five LGBTQ communities can be renamed but are
 * never created or closed here.
 */

export type Actor = { userId: string; profile: Viewer };
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Character counts; minimums kept low because Chinese says a lot in few characters. */
export const PROPOSAL_LIMITS = { name: [2, 40], description: [4, 200], reason: [10, 1000] } as const;

export type CommunityAdminError =
  | "forbidden"
  | "not-found"
  | "already-pending"
  | "name-taken"
  | "invalid-name"
  | "invalid-description"
  | "invalid-reason"
  | "not-interest";
type Fail = { ok: false; error: CommunityAdminError };
const fail = (error: CommunityAdminError): Fail => ({ ok: false, error });
const isAdmin = (a: Actor) => canEnterMemberArea(a.profile) && a.profile.role === "admin";
const within = (s: string, [min, maxLen]: readonly [number, number]) => s.length >= min && s.length <= maxLen;

export type BilingualInput = { zh?: string; en?: string };

/** Accepts one or both languages; the missing one falls back to the other so every page has a name. */
function bilingual(input: BilingualInput, limits: readonly [number, number]): LocalizedText | null {
  const zh = (input.zh ?? "").trim();
  const en = (input.en ?? "").trim();
  if (!zh && !en) return null;
  if ((zh && !within(zh, limits)) || (en && !within(en, limits))) return null;
  return { en: en || zh, zh: zh || en };
}

async function nameTaken(db: Db | Tx, names: string[], exceptId?: string) {
  const conditions = names.flatMap((n) => [
    ilike(sql`${community.name}->>'en'`, n),
    ilike(sql`${community.name}->>'zh'`, n),
  ]);
  const rows = await db
    .select({ id: community.id })
    .from(community)
    .where(or(...conditions));
  return rows.some((r) => r.id !== exceptId);
}

async function uniqueSlug(tx: Tx, englishName: string): Promise<string> {
  const base =
    englishName
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30) || `c-${randomUUID().slice(0, 6)}`;
  for (let i = 1; i < 50; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    // Interest communities use their slug as URL path, so it must be free as either.
    const [hit] = await tx
      .select({ id: community.id })
      .from(community)
      .where(or(eq(community.slug, slug), eq(community.path, slug)));
    if (!hit) return slug;
  }
  return `c-${randomUUID().slice(0, 8)}`;
}

/** Creates an interest community with one "Chat" topic. Returns its id and slug. */
async function createInterestTx(tx: Tx, input: { name: LocalizedText; description: LocalizedText }) {
  const [{ top }] = await tx.select({ top: max(community.sortOrder) }).from(community);
  const id = randomUUID();
  const slug = await uniqueSlug(tx, input.name.en);
  await tx.insert(community).values({
    id,
    slug,
    // Interest communities keep readable URLs; only LGBTQ ones get random paths.
    path: slug,
    name: input.name,
    description: input.description,
    kind: "interest",
    sortOrder: (top ?? 0) + 10,
  });
  await tx.insert(circle).values({
    id: randomUUID(),
    slug: `${slug}-chat`,
    name: { en: "Chat", zh: "聊聊" },
    description: input.description,
    visibility: "open",
    minTrustLevel: 0,
    communityId: id,
  });
  return { id, slug };
}

/* ------------------------------- Proposals ------------------------------- */

/** A member (trust 1+) asks for a new interest community. One open proposal at a time. */
export async function proposeInterestCommunity(
  db: Db,
  actor: Actor,
  input: { name: string; description: string; reason: string },
): Promise<{ ok: true } | Fail> {
  if (!canEnterMemberArea(actor.profile) || !can(actor.profile, "post")) return fail("forbidden");
  const name = input.name.trim();
  const description = input.description.trim();
  const reason = input.reason.trim();
  if (!within(name, PROPOSAL_LIMITS.name)) return fail("invalid-name");
  if (!within(description, PROPOSAL_LIMITS.description)) return fail("invalid-description");
  if (!within(reason, PROPOSAL_LIMITS.reason)) return fail("invalid-reason");
  if (await nameTaken(db, [name])) return fail("name-taken");
  try {
    await db.insert(communityProposal).values({ id: randomUUID(), userId: actor.userId, name, description, reason });
  } catch (e) {
    if (isUniqueViolation(e, "community_proposal_one_pending")) return fail("already-pending");
    throw e;
  }
  return { ok: true };
}

/** The member's most recent proposal, to show its status. */
export async function latestProposal(db: Db, userId: string) {
  const [row] = await db
    .select({
      id: communityProposal.id,
      name: communityProposal.name,
      status: communityProposal.status,
      communitySlug: community.slug,
    })
    .from(communityProposal)
    .leftJoin(community, eq(community.id, communityProposal.communityId))
    .where(eq(communityProposal.userId, userId))
    .orderBy(desc(communityProposal.createdAt))
    .limit(1);
  return row ?? null;
}

export async function listPendingProposals(db: Db) {
  return db
    .select({
      id: communityProposal.id,
      name: communityProposal.name,
      description: communityProposal.description,
      reason: communityProposal.reason,
      createdAt: communityProposal.createdAt,
      handle: profile.handle,
    })
    .from(communityProposal)
    .innerJoin(profile, eq(profile.userId, communityProposal.userId))
    .where(eq(communityProposal.status, "pending"))
    .orderBy(asc(communityProposal.createdAt));
}

/**
 * Admins approve (with the final bilingual name and description) or decline.
 * Approval creates the community; the proposer joins as its moderator.
 */
export async function decideProposal(
  db: Db,
  actor: Actor,
  input: { proposalId: string; decision: "approved" | "rejected"; name?: BilingualInput; description?: BilingualInput },
): Promise<{ ok: true; slug?: string } | Fail> {
  if (!isAdmin(actor)) return fail("forbidden");
  const name = input.decision === "approved" ? bilingual(input.name ?? {}, PROPOSAL_LIMITS.name) : null;
  const description =
    input.decision === "approved" ? bilingual(input.description ?? {}, PROPOSAL_LIMITS.description) : null;
  if (input.decision === "approved" && !name) return fail("invalid-name");
  if (input.decision === "approved" && !description) return fail("invalid-description");
  if (name && (await nameTaken(db, [name.en, name.zh ?? name.en]))) return fail("name-taken");

  return db.transaction(async (tx) => {
    const [p] = await tx
      .select()
      .from(communityProposal)
      .where(and(eq(communityProposal.id, input.proposalId), eq(communityProposal.status, "pending")))
      .for("update");
    if (!p) return fail("not-found");
    let created: { id: string; slug: string } | null = null;
    if (input.decision === "approved" && name && description) {
      created = await createInterestTx(tx, { name, description });
      await joinCommunityTx(tx, { communityId: created.id, userId: p.userId });
      await tx
        .update(communityMember)
        .set({ role: "moderator" })
        .where(and(eq(communityMember.communityId, created.id), eq(communityMember.userId, p.userId)));
      await tx
        .update(circleMember)
        .set({ role: "moderator" })
        .where(
          and(
            eq(circleMember.userId, p.userId),
            sql`${circleMember.circleId} in (select id from ${circle} where community_id = ${created.id})`,
          ),
        );
    }
    await tx
      .update(communityProposal)
      .set({
        status: input.decision,
        communityId: created?.id ?? null,
        reason: null,
        reviewerId: actor.userId,
        decidedAt: new Date(),
      })
      .where(eq(communityProposal.id, p.id));
    await notify(tx, {
      userId: p.userId,
      kind: "proposal",
      outcome: input.decision,
      href: created ? `/communities/${created.slug}` : "/circles",
    });
    await audit(tx, actor.userId, `community.proposal-${input.decision}`, created?.id ?? p.id);
    return { ok: true as const, slug: created?.slug };
  });
}

/* ------------------------------ Admin edits ------------------------------ */

export async function createInterestCommunity(
  db: Db,
  actor: Actor,
  input: { name: BilingualInput; description: BilingualInput },
): Promise<{ ok: true; slug: string } | Fail> {
  if (!isAdmin(actor)) return fail("forbidden");
  const name = bilingual(input.name, PROPOSAL_LIMITS.name);
  const description = bilingual(input.description, PROPOSAL_LIMITS.description);
  if (!name) return fail("invalid-name");
  if (!description) return fail("invalid-description");
  if (await nameTaken(db, [name.en, name.zh ?? name.en])) return fail("name-taken");
  return db.transaction(async (tx) => {
    const created = await createInterestTx(tx, { name, description });
    await audit(tx, actor.userId, "community.created", created.id);
    return { ok: true as const, slug: created.slug };
  });
}

/** Rename or re-describe any community (LGBTQ ones included). */
export async function updateCommunityText(
  db: Db,
  actor: Actor,
  input: { communityId: string; name: BilingualInput; description: BilingualInput },
): Promise<{ ok: true } | Fail> {
  if (!isAdmin(actor)) return fail("forbidden");
  const name = bilingual(input.name, PROPOSAL_LIMITS.name);
  const description = bilingual(input.description, PROPOSAL_LIMITS.description);
  if (!name) return fail("invalid-name");
  if (!description) return fail("invalid-description");
  if (await nameTaken(db, [name.en, name.zh ?? name.en], input.communityId)) return fail("name-taken");
  const rows = await db
    .update(community)
    .set({ name, description })
    .where(eq(community.id, input.communityId))
    .returning({ id: community.id });
  if (!rows.length) return fail("not-found");
  await audit(db, actor.userId, "community.updated", input.communityId);
  return { ok: true };
}

/** Close (or reopen) an interest community: hidden and unreadable while closed; nothing is deleted. */
export async function setCommunityClosed(
  db: Db,
  actor: Actor,
  input: { communityId: string; closed: boolean },
): Promise<{ ok: true } | Fail> {
  if (!isAdmin(actor)) return fail("forbidden");
  const [c] = await db.select({ kind: community.kind }).from(community).where(eq(community.id, input.communityId));
  if (!c) return fail("not-found");
  if (c.kind !== "interest") return fail("not-interest");
  await db
    .update(community)
    .set({ archivedAt: input.closed ? new Date() : null })
    .where(eq(community.id, input.communityId));
  await audit(db, actor.userId, input.closed ? "community.closed" : "community.reopened", input.communityId);
  return { ok: true };
}

/** Every community for the admin console, closed ones included. */
export async function listAllCommunities(db: Db) {
  return db.select().from(community).orderBy(asc(community.sortOrder), asc(community.createdAt));
}

export const isOpen = isNull(community.archivedAt);

async function audit(db: Db | Tx, actorId: string, action: string, targetId: string) {
  await db.insert(auditLog).values({ id: randomUUID(), actorId, action, targetType: "community", targetId });
}
