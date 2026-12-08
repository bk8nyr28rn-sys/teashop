"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { hasLocale } from "@/i18n/config";
import { getViewer } from "@/lib/dal";
import { createInvite } from "@/lib/membership";

export type InviteFormState = { code?: string; error?: "not-allowed" } | undefined;

/** Every invite code belongs to a community the inviter is in (admins: any). */
export async function createInviteAction(
  locale: string,
  _prev: InviteFormState,
  fd: FormData,
): Promise<InviteFormState> {
  if (!hasLocale(locale)) throw new Error("Unsupported locale");
  const viewer = await getViewer();
  if (!viewer) redirect(`/${locale}/sign-in`);
  const communityId = String(fd.get("communityId") ?? "");
  if (!communityId) return { error: "not-allowed" };
  const result = await createInvite(getDb(), { inviterId: viewer.userId, communityId });
  return result.ok ? { code: result.code } : { error: result.error };
}
