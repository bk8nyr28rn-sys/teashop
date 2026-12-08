"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { hasLocale } from "@/i18n/config";
import { deleteAccount, setPronouns, signOutOtherSessions } from "@/lib/accounts";
import { unblockMember } from "@/lib/community";
import { getAuth } from "@/lib/auth";
import { getViewer, isFreshSession } from "@/lib/dal";
import { confirmSetup, verifyStepUp, type MfaError } from "@/lib/mfa";
import { safeNext } from "@/lib/safe-next";

async function viewerOrSignIn(locale: string) {
  if (!hasLocale(locale)) throw new Error("Unsupported locale");
  const viewer = await getViewer();
  if (!viewer) redirect(`/${locale}/sign-in`);
  return viewer;
}

/* ------------------------------- Pronouns ------------------------------- */

export type PronounsState = { ok?: boolean; error?: "invalid"; values?: Record<string, string> } | undefined;

/** Preset radio ("she" / "he" / "they"), "custom" + text, or "" to show nothing. */
export async function savePronounsAction(locale: string, _prev: PronounsState, fd: FormData): Promise<PronounsState> {
  const viewer = await viewerOrSignIn(locale);
  const choice = String(fd.get("pronouns") ?? "");
  const custom = String(fd.get("custom") ?? "");
  const res = await setPronouns(getDb(), viewer.userId, choice === "custom" ? custom : choice);
  if (!res.ok) return { error: "invalid", values: { pronouns: choice, custom } };
  refresh();
  return { ok: true };
}

/* ------------------------------- Blocking ------------------------------- */

export async function unblockAction(locale: string, handle: string) {
  const viewer = await viewerOrSignIn(locale);
  await unblockMember(getDb(), viewer, handle);
  refresh();
}

/* ------------------------------- Devices -------------------------------- */

export type SignOutState = { count?: number } | undefined;

export async function signOutOthersAction(locale: string): Promise<SignOutState> {
  const viewer = await viewerOrSignIn(locale);
  return { count: await signOutOtherSessions(getDb(), viewer.userId, viewer.session.id) };
}

/** Ends the current session so the user can re-authenticate (e.g. before deleting). */
export async function reauthenticateAction(locale: string) {
  if (!hasLocale(locale)) throw new Error("Unsupported locale");
  await getAuth()
    .api.signOut({ headers: await headers() })
    .catch(() => undefined);
  redirect(`/${locale}/sign-in`);
}

/* ------------------------------- Deletion ------------------------------- */

export type DeleteState = { error?: "stale-session" | "mismatch" } | undefined;

export async function deleteAccountAction(locale: string, _prev: DeleteState, fd: FormData): Promise<DeleteState> {
  const viewer = await viewerOrSignIn(locale);
  // Destructive + irreversible: require a recent sign-in (someone may have
  // picked up an unlocked phone) and an exact typed confirmation.
  if (!isFreshSession(viewer)) return { error: "stale-session" };
  const typed = String(fd.get("confirm") ?? "").trim();
  if (typed !== (viewer.profile.handle ?? "DELETE")) return { error: "mismatch" };

  // Clear the cookie first (the session row disappears with the user anyway).
  await getAuth()
    .api.signOut({ headers: await headers() })
    .catch(() => undefined);
  await deleteAccount(getDb(), viewer.userId);
  redirect(`/${locale}/goodbye`);
}

/* ---------------------------- Staff 2FA (MFA) --------------------------- */

export type MfaFormState = { error?: MfaError; backupCodes?: string[] } | undefined;

function isStaff(viewer: Awaited<ReturnType<typeof viewerOrSignIn>>) {
  return viewer.staffMfa !== null;
}

export async function confirmMfaSetupAction(locale: string, _prev: MfaFormState, fd: FormData): Promise<MfaFormState> {
  const viewer = await viewerOrSignIn(locale);
  if (!isStaff(viewer)) redirect(`/${locale}/settings`);
  const res = await confirmSetup(getDb(), {
    userId: viewer.userId,
    sessionId: viewer.session.id,
    code: String(fd.get("code") ?? ""),
  });
  // Backup codes are returned once, straight to the browser that enrolled.
  return res.ok ? { backupCodes: res.backupCodes } : { error: res.error };
}

/** Where to go once verified: the page that asked for it, or the person's own workspace. */
function afterVerify(locale: string, viewer: Awaited<ReturnType<typeof viewerOrSignIn>>, next: string | null) {
  const home = viewer.realRole === "admin" ? "admin" : viewer.realRole === "responder" ? "responder" : "circles";
  return safeNext(locale, next) ?? `/${locale}/${home}`;
}

export async function verifyMfaAction(
  locale: string,
  next: string | null,
  _prev: MfaFormState,
  fd: FormData,
): Promise<MfaFormState> {
  const viewer = await viewerOrSignIn(locale);
  if (!isStaff(viewer)) redirect(`/${locale}/settings`);
  const res = await verifyStepUp(getDb(), {
    userId: viewer.userId,
    sessionId: viewer.session.id,
    code: String(fd.get("code") ?? ""),
  });
  if (!res.ok) return { error: res.error };
  redirect(afterVerify(locale, viewer, next));
}
