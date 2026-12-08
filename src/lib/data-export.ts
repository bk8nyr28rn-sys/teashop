import { randomUUID } from "node:crypto";
import { desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db";
import {
  application,
  auditLog,
  block,
  circle,
  circleMember,
  comment,
  community,
  communityApplication,
  communityMember,
  communityProposal,
  notification,
  post,
  profile,
  question,
  report,
} from "@/db/schema";

/**
 * Everything we hold about one member, as JSON they can download. Only their
 * own data: what they wrote, chose and were told — never who reported them,
 * who blocked them, or other people's texts (for questions they answered,
 * only their own answers are included).
 */
export async function buildDataExport(db: Db, userId: string, email: string) {
  const [p] = await db.select().from(profile).where(eq(profile.userId, userId));
  const [
    communities,
    circles,
    posts,
    comments,
    asked,
    answered,
    signUp,
    communityApps,
    proposals,
    notifications,
    blocked,
    reports,
  ] = await Promise.all([
    db
      .select({
        name: community.name,
        kind: community.kind,
        role: communityMember.role,
        joinedAt: communityMember.createdAt,
      })
      .from(communityMember)
      .innerJoin(community, eq(community.id, communityMember.communityId))
      .where(eq(communityMember.userId, userId)),
    db
      .select({
        name: circle.name,
        role: circleMember.role,
        status: circleMember.status,
        joinedAt: circleMember.createdAt,
      })
      .from(circleMember)
      .innerJoin(circle, eq(circle.id, circleMember.circleId))
      .where(eq(circleMember.userId, userId)),
    db
      .select({
        id: post.id,
        title: post.title,
        body: post.body,
        createdAt: post.createdAt,
        editedAt: post.editedAt,
        removedAt: post.removedAt,
      })
      .from(post)
      .where(eq(post.authorId, userId))
      .orderBy(desc(post.createdAt)),
    db
      .select({
        postId: comment.postId,
        body: comment.body,
        createdAt: comment.createdAt,
        removedAt: comment.removedAt,
      })
      .from(comment)
      .where(eq(comment.authorId, userId))
      .orderBy(desc(comment.createdAt)),
    db
      .select({
        title: question.title,
        body: question.body,
        answer: question.answer,
        status: question.status,
        priceCents: question.priceCents,
        refundedCents: question.refundedCents,
        currency: question.currency,
        createdAt: question.createdAt,
        answeredAt: question.answeredAt,
      })
      .from(question)
      .where(eq(question.askerId, userId)),
    db
      .select({ answer: question.answer, answeredAt: question.answeredAt })
      .from(question)
      .where(sql`${question.responderId} = ${userId} and ${question.answer} is not null`),
    db
      .select({ status: application.status, answers: application.answers, createdAt: application.createdAt })
      .from(application)
      .where(eq(application.userId, userId)),
    db
      .select({
        status: communityApplication.status,
        answer: communityApplication.answer,
        createdAt: communityApplication.createdAt,
      })
      .from(communityApplication)
      .where(eq(communityApplication.userId, userId)),
    db
      .select({
        name: communityProposal.name,
        description: communityProposal.description,
        reason: communityProposal.reason,
        status: communityProposal.status,
        createdAt: communityProposal.createdAt,
      })
      .from(communityProposal)
      .where(eq(communityProposal.userId, userId)),
    db
      .select({
        kind: notification.kind,
        outcome: notification.outcome,
        createdAt: notification.createdAt,
        readAt: notification.readAt,
      })
      .from(notification)
      .where(eq(notification.userId, userId)),
    db
      .select({ handle: profile.handle, since: block.createdAt })
      .from(block)
      .innerJoin(profile, eq(profile.userId, block.blockedId))
      .where(eq(block.blockerId, userId)),
    db
      .select({ reason: report.reason, details: report.details, status: report.status, createdAt: report.createdAt })
      .from(report)
      .where(eq(report.reporterId, userId)),
  ]);

  return {
    exportedAt: new Date().toISOString(),
    account: {
      email,
      handle: p?.handle ?? null,
      pronouns: p?.pronouns ?? null,
      language: p?.locale ?? null,
      status: p?.status ?? null,
      role: p?.role ?? null,
      trustLevel: p?.trustLevel ?? null,
      joinedAt: p?.createdAt ?? null,
      approvedAt: p?.approvedAt ?? null,
      ageConfirmedAt: p?.ageConfirmedAt ?? null,
      sensitiveDataConsentAt: p?.sensitiveConsentAt ?? null,
    },
    communities,
    circles,
    posts,
    comments,
    questionsAsked: asked,
    answersWritten: answered,
    applications: { signUp, communities: communityApps, communityProposals: proposals },
    notifications,
    blocked,
    reportsMade: reports,
  };
}

export async function logDataExport(db: Db, userId: string) {
  await db
    .insert(auditLog)
    .values({ id: randomUUID(), actorId: userId, action: "account.exported", targetType: "user", targetId: userId });
}
