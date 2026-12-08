import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db";
import { application, auditLog, community, invite, profile, type ApplicationAnswers } from "@/db/schema";
import { ANSWER_MAX, ANSWER_MIN, APPLICATION_QUESTIONS } from "./application-questions";
import { consumeInvite, isProtectedKind, joinCommunityTx, membershipIn } from "./communities";
import { isUniqueViolation } from "./db-errors";
import { generateInviteCode, normalizeInviteCode } from "./invite-code";
import { notify } from "./notifications";
import { can } from "./permissions";

/**
 * Membership state transitions. Every function takes `db` so it can run
 * against a test database; server actions are thin wrappers around these.
 */

const HANDLE_RE = /^[a-z0-9_]{3,20}$/;

export function normalizeHandle(input: string): string | null {
  const h = input.trim().toLowerCase();
  return HANDLE_RE.test(h) ? h : null;
}

export async function ensureProfile(db: Db, userId: string) {
  await db.insert(profile).values({ userId }).onConflictDoNothing();
  const [row] = await db.select().from(profile).where(eq(profile.userId, userId));
  return row;
}

/**
 * `sensitiveConsent`: they ticked the box agreeing that we process their LGBTQ
 * community choice (it reveals sexual orientation or gender identity). Needed
 * whenever joining involves an LGBTQ community.
 */
type JoinBase = { userId: string; handle: string; ageConfirmed: boolean; sensitiveConsent?: boolean };

export type JoinError =
  | "age-not-confirmed"
  | "invalid-handle"
  | "handle-taken"
  | "invalid-invite"
  | "invalid-answers"
  | "invalid-communities"
  | "consent-required"
  | "not-allowed";

export type JoinResult = { ok: true } | { ok: false; error: JoinError };

/** Statuses from which a user may (re)start joining. */
const CAN_START_JOIN = ["new", "rejected", "pending"] as const;

export async function redeemInvite(db: Db, input: JoinBase & { code: string }): Promise<JoinResult> {
  if (!input.ageConfirmed) return { ok: false, error: "age-not-confirmed" };
  const handle = normalizeHandle(input.handle);
  if (!handle) return { ok: false, error: "invalid-handle" };
  const code = normalizeInviteCode(input.code);
  if (!code) return { ok: false, error: "invalid-invite" };
  // A code for an LGBTQ community reveals something sensitive: ask before using it (and before consuming it).
  const [target] = await db
    .select({ kind: community.kind })
    .from(invite)
    .leftJoin(community, eq(community.id, invite.communityId))
    .where(eq(invite.code, code));
  const sensitive = !!target?.kind && isProtectedKind(target.kind);
  if (sensitive && !input.sensitiveConsent) return { ok: false, error: "consent-required" };

  try {
    return await db.transaction(async (tx) => {
      const [me] = await tx
        .select({ status: profile.status })
        .from(profile)
        .where(eq(profile.userId, input.userId))
        .for("update");
      if (!me || !(CAN_START_JOIN as readonly string[]).includes(me.status)) {
        return { ok: false, error: "not-allowed" } as const;
      }

      // Atomically consume one use; concurrent redemptions cannot overshoot.
      const now = new Date();
      const used = await consumeInvite(tx, code, input.userId);
      // Nothing has been written yet, so returning leaves no partial state.
      if (!used) return { ok: false, error: "invalid-invite" } as const;

      await tx
        .update(application)
        .set({ status: "withdrawn", answers: null, decidedAt: now })
        .where(and(eq(application.userId, input.userId), eq(application.status, "pending")));

      await tx
        .update(profile)
        .set({
          status: "approved",
          approvedAt: now,
          invitedBy: used.inviterId,
          handle,
          ageConfirmedAt: now,
          ...(sensitive ? { sensitiveConsentAt: now } : {}),
        })
        .where(eq(profile.userId, input.userId));

      // The code's community: straight in, no review.
      if (used.communityId) {
        await joinCommunityTx(tx, { communityId: used.communityId, userId: input.userId, invitedBy: used.inviterId });
      }

      await tx.insert(auditLog).values({
        id: randomUUID(),
        actorId: input.userId,
        action: "invite.redeemed",
        targetType: "invite",
        targetId: code,
      });
      return { ok: true } as const;
    });
  } catch (e) {
    if (isUniqueViolation(e, "profile_handle_unique")) return { ok: false, error: "handle-taken" };
    throw e;
  }
}

/**
 * Sign-up applications pick at most one orientation community (L, G, B, Q) and,
 * optionally, the trans & non-binary community — at least one of the two, so a
 * straight trans person can join with just that one. Interest communities are
 * joined freely after approval.
 */
async function validCommunityChoice(db: Db, ids: string[]): Promise<string[] | null> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0 || unique.length > 2) return null;
  const rows = await db.select({ kind: community.kind }).from(community).where(inArray(community.id, unique));
  if (rows.length !== unique.length) return null;
  const orientation = rows.filter((r) => r.kind === "identity").length;
  const gender = rows.filter((r) => r.kind === "gender").length;
  return orientation <= 1 && gender <= 1 && orientation + gender === unique.length ? unique : null;
}

export async function submitApplication(
  db: Db,
  input: JoinBase & { answers: Record<string, string>; communityIds: string[] },
): Promise<JoinResult> {
  if (!input.ageConfirmed) return { ok: false, error: "age-not-confirmed" };
  const handle = normalizeHandle(input.handle);
  if (!handle) return { ok: false, error: "invalid-handle" };
  const communityIds = await validCommunityChoice(db, input.communityIds);
  if (!communityIds) return { ok: false, error: "invalid-communities" };
  // Every application names an LGBTQ community, so it always needs the explicit consent.
  if (!input.sensitiveConsent) return { ok: false, error: "consent-required" };

  const answers: ApplicationAnswers = [];
  for (const questionId of APPLICATION_QUESTIONS) {
    const answer = (input.answers[questionId] ?? "").trim();
    if (answer.length < ANSWER_MIN || answer.length > ANSWER_MAX) {
      return { ok: false, error: "invalid-answers" };
    }
    answers.push({ questionId, answer });
  }

  try {
    return await db.transaction(async (tx) => {
      const [me] = await tx
        .select({ status: profile.status })
        .from(profile)
        .where(eq(profile.userId, input.userId))
        .for("update");
      if (!me || !["new", "rejected"].includes(me.status)) {
        return { ok: false, error: "not-allowed" } as const;
      }
      await tx.insert(application).values({ id: randomUUID(), userId: input.userId, answers, communityIds });
      await tx
        .update(profile)
        .set({ status: "pending", handle, ageConfirmedAt: new Date(), sensitiveConsentAt: new Date() })
        .where(eq(profile.userId, input.userId));
      return { ok: true } as const;
    });
  } catch (e) {
    if (isUniqueViolation(e, "profile_handle_unique")) return { ok: false, error: "handle-taken" };
    if (isUniqueViolation(e, "application_one_pending_per_user")) return { ok: false, error: "not-allowed" };
    throw e;
  }
}

export type Decision = "approved" | "rejected";

export type DecideResult =
  { ok: true; evidenceKeyToDelete: string | null } | { ok: false; error: "not-found" | "self-review" };

/**
 * Approve or reject an application. Answers and the evidence reference are
 * wiped in the same transaction; the caller must delete the stored evidence
 * object returned in `evidenceKeyToDelete`.
 */
export async function decideApplication(
  db: Db,
  input: { applicationId: string; reviewerId: string; decision: Decision },
): Promise<DecideResult> {
  return db.transaction(async (tx) => {
    const [app] = await tx
      .select()
      .from(application)
      .where(and(eq(application.id, input.applicationId), eq(application.status, "pending")))
      .for("update");
    if (!app) return { ok: false, error: "not-found" } as const;
    if (app.userId === input.reviewerId) return { ok: false, error: "self-review" } as const;

    const now = new Date();
    await tx
      .update(application)
      .set({
        status: input.decision,
        reviewerId: input.reviewerId,
        decidedAt: now,
        answers: null,
        communityIds: null,
        evidenceKey: null,
        evidenceExpiresAt: null,
      })
      .where(eq(application.id, app.id));

    if (input.decision === "approved") {
      // The identity community picked at sign-up (one at most, even for older applications).
      const picked = app.communityIds ?? [];
      const rows = picked.length
        ? await tx
            .select({ id: community.id, kind: community.kind })
            .from(community)
            .where(inArray(community.id, picked))
        : [];
      let identityTaken = false;
      for (const c of rows) {
        if (c.kind === "identity") {
          if (identityTaken) continue;
          identityTaken = true;
        }
        await joinCommunityTx(tx, { communityId: c.id, userId: app.userId });
      }
      await notify(tx, { userId: app.userId, kind: "application", outcome: "approved", href: "/home" });
    }

    await tx
      .update(profile)
      .set(input.decision === "approved" ? { status: "approved", approvedAt: now } : { status: "rejected" })
      .where(and(eq(profile.userId, app.userId), eq(profile.status, "pending")));

    await tx.insert(auditLog).values({
      id: randomUUID(),
      actorId: input.reviewerId,
      action: `application.${input.decision}`,
      targetType: "application",
      targetId: app.id,
    });
    return { ok: true, evidenceKeyToDelete: app.evidenceKey } as const;
  });
}

export type CreateInviteResult = { ok: true; code: string } | { ok: false; error: "not-allowed" };

/**
 * Invite codes belong to a community: the redeemer goes straight into it.
 * Members (trust 2+) may only invite to communities they're in; codes without
 * a community (public square only) are admin-only.
 */
export async function createInvite(
  db: Db,
  input: { inviterId: string; communityId?: string | null; maxUses?: number; ttlDays?: number },
): Promise<CreateInviteResult> {
  const [me] = await db.select().from(profile).where(eq(profile.userId, input.inviterId));
  if (!me || !can(me, "createInvite")) return { ok: false, error: "not-allowed" };
  const admin = me.role === "admin";
  if (input.communityId) {
    const [c] = await db
      .select({ id: community.id, kind: community.kind })
      .from(community)
      .where(eq(community.id, input.communityId));
    // Codes open identity communities only; interest communities are free to join.
    if (!c || !isProtectedKind(c.kind)) return { ok: false, error: "not-allowed" };
    if (!admin && !(await membershipIn(db, c.id, input.inviterId))) return { ok: false, error: "not-allowed" };
  } else if (!admin) {
    return { ok: false, error: "not-allowed" };
  }

  const maxUses = Math.min(Math.max(input.maxUses ?? 1, 1), admin ? 100 : 3);
  const ttlDays = Math.min(Math.max(input.ttlDays ?? 7, 1), 30);
  const code = generateInviteCode();
  await db.insert(invite).values({
    code,
    inviterId: input.inviterId,
    communityId: input.communityId ?? null,
    maxUses,
    expiresAt: new Date(Date.now() + ttlDays * 86_400_000),
  });
  return { ok: true, code };
}

/** Pending applications, oldest first (for the admin review queue). */
export async function listPendingApplications(db: Db, limit = 50) {
  return db
    .select({
      id: application.id,
      answers: application.answers,
      communityIds: application.communityIds,
      createdAt: application.createdAt,
      handle: profile.handle,
    })
    .from(application)
    .innerJoin(profile, eq(profile.userId, application.userId))
    .where(inArray(application.status, ["pending"]))
    .orderBy(application.createdAt)
    .limit(limit);
}
