import { and, eq, inArray, lt } from "drizzle-orm";
import type { Db } from "@/db";
import {
  application,
  auditLog,
  communityApplication,
  communityProposal,
  profile,
  session,
  verification,
} from "@/db/schema";
import { purgeOldNotifications } from "./notifications";

/**
 * Data retention: what we keep, and for how long. The privacy policy quotes
 * these numbers, so change both together. Runs daily from the cron route.
 */
export const RETENTION = {
  /** Applications nobody decided are withdrawn and their texts deleted. */
  undecidedApplicationDays: 30,
  /** Who did what in the admin console (accountability), then deleted. */
  auditLogDays: 730,
} as const;

const DAY = 24 * 60 * 60_000;

export type RetentionReport = {
  applications: number;
  communityApplications: number;
  proposals: number;
  sessions: number;
  codes: number;
  auditEntries: number;
};

export async function runRetention(db: Db, now = new Date()): Promise<RetentionReport> {
  const stale = new Date(now.getTime() - RETENTION.undecidedApplicationDays * DAY);

  // Sign-up applications: withdrawn, answers and community choice deleted; the person may apply again.
  const apps = await db
    .update(application)
    .set({ status: "withdrawn", answers: null, communityIds: null, decidedAt: now })
    .where(and(eq(application.status, "pending"), lt(application.createdAt, stale)))
    .returning({ userId: application.userId });
  if (apps.length) {
    await db
      .update(profile)
      .set({ status: "new" })
      .where(
        and(
          inArray(
            profile.userId,
            apps.map((a) => a.userId),
          ),
          eq(profile.status, "pending"),
        ),
      );
  }

  const communityApps = await db
    .update(communityApplication)
    .set({ status: "withdrawn", answer: null, decidedAt: now })
    .where(and(eq(communityApplication.status, "pending"), lt(communityApplication.createdAt, stale)))
    .returning({ id: communityApplication.id });

  const proposals = await db
    .update(communityProposal)
    .set({ status: "withdrawn", reason: null, decidedAt: now })
    .where(and(eq(communityProposal.status, "pending"), lt(communityProposal.createdAt, stale)))
    .returning({ id: communityProposal.id });

  // Expired sign-ins and one-time codes serve no one (MFA verifications go with their session).
  const sessions = await db.delete(session).where(lt(session.expiresAt, now)).returning({ id: session.id });
  const codes = await db.delete(verification).where(lt(verification.expiresAt, now)).returning({ id: verification.id });

  await purgeOldNotifications(db, now);

  const audit = await db
    .delete(auditLog)
    .where(lt(auditLog.createdAt, new Date(now.getTime() - RETENTION.auditLogDays * DAY)))
    .returning({ id: auditLog.id });

  return {
    applications: apps.length,
    communityApplications: communityApps.length,
    proposals: proposals.length,
    sessions: sessions.length,
    codes: codes.length,
    auditEntries: audit.length,
  };
}
