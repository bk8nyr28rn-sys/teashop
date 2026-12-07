"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { hasLocale } from "@/i18n/config";
import {
  applyToCommunity,
  decideCommunityApplication,
  joinInterestCommunity,
  leaveInterestCommunity,
  redeemCommunityInvite,
  type CommunityError,
} from "@/lib/communities";
import { proposeInterestCommunity, type CommunityAdminError } from "@/lib/community-admin";
import { getViewer, moderationLock } from "@/lib/dal";
import { createInvite } from "@/lib/membership";

export type CommunityFormState =
  { error?: CommunityError; done?: boolean; code?: string; values?: Record<string, string> } | undefined;

async function member(locale: string) {
  if (!hasLocale(locale)) throw new Error("Unsupported locale");
  const viewer = await getViewer();
  if (!viewer) redirect(`/${locale}/sign-in`);
  return viewer;
}

/** An existing member uses an invite code to enter that code's community. */
export async function redeemCodeAction(
  locale: string,
  _prev: CommunityFormState,
  fd: FormData,
): Promise<CommunityFormState> {
  const viewer = await member(locale);
  const code = String(fd.get("code") ?? "");
  const sensitiveConsent = fd.get("sensitiveConsent") === "on";
  const res = await redeemCommunityInvite(getDb(), viewer, code, { sensitiveConsent });
  if (!res.ok) return { error: res.error, values: { code, sensitiveConsent: sensitiveConsent ? "on" : "" } };
  redirect(`/${locale}/communities/${res.path}`);
}

export async function applyCommunityAction(
  locale: string,
  communityId: string,
  _prev: CommunityFormState,
  fd: FormData,
): Promise<CommunityFormState> {
  const viewer = await member(locale);
  const answer = String(fd.get("answer") ?? "");
  const confirmLeave = String(fd.get("confirmLeave") ?? "");
  const sensitiveConsent = fd.get("sensitiveConsent") === "on";
  const res = await applyToCommunity(getDb(), viewer, { communityId, answer, confirmLeave, sensitiveConsent });
  if (!res.ok) return { error: res.error, values: { answer, sensitiveConsent: sensitiveConsent ? "on" : "" } };
  refresh();
  return { done: true };
}

/** Community moderators (for their community) and admins. */
export async function decideCommunityAppAction(
  locale: string,
  applicationId: string,
  decision: "approved" | "rejected",
) {
  const viewer = await member(locale);
  // Moderators decide only after two-step verification (admins already passed theirs).
  if (moderationLock(viewer)) redirect(`/${locale}/settings/security`);
  await decideCommunityApplication(getDb(), viewer, { applicationId, decision });
  refresh();
}

/** Bound with (locale, communityId); the form's previous state isn't needed. */
export async function createCommunityInviteAction(locale: string, communityId: string): Promise<CommunityFormState> {
  const viewer = await member(locale);
  const res = await createInvite(getDb(), { inviterId: viewer.userId, communityId });
  return res.ok ? { code: res.code } : { error: "forbidden" };
}

/** Interest communities: join or leave with one click. */
export async function joinInterestAction(locale: string, communityId: string) {
  const viewer = await member(locale);
  await joinInterestCommunity(getDb(), viewer, communityId);
  refresh();
}

export async function leaveInterestAction(locale: string, communityId: string) {
  const viewer = await member(locale);
  await leaveInterestCommunity(getDb(), viewer, communityId);
  refresh();
}

export type ProposeFormState =
  { error?: CommunityAdminError; done?: boolean; values?: Record<string, string> } | undefined;

/** A member proposes a new interest community; admins review it. */
export async function proposeCommunityAction(
  locale: string,
  _prev: ProposeFormState,
  fd: FormData,
): Promise<ProposeFormState> {
  const viewer = await member(locale);
  const values = {
    name: String(fd.get("name") ?? ""),
    description: String(fd.get("description") ?? ""),
    reason: String(fd.get("reason") ?? ""),
  };
  const res = await proposeInterestCommunity(getDb(), viewer, values);
  if (!res.ok) return { error: res.error, values };
  refresh();
  return { done: true };
}
