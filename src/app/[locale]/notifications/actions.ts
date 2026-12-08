"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { hasLocale } from "@/i18n/config";
import { getViewer } from "@/lib/dal";
import { markAllRead, openNotification } from "@/lib/notifications";

async function viewerOrSignIn(locale: string) {
  if (!hasLocale(locale)) throw new Error("Unsupported locale");
  const viewer = await getViewer();
  if (!viewer) redirect(`/${locale}/sign-in`);
  return viewer;
}

/** Marks it read and opens the page it points to. */
export async function openNotificationAction(locale: string, id: string) {
  const viewer = await viewerOrSignIn(locale);
  const href = await openNotification(getDb(), viewer.userId, id);
  // The header's unread count lives in the layout, which a redirect alone doesn't re-render.
  refresh();
  redirect(`/${locale}${href ?? "/notifications"}`);
}

export async function markAllReadAction(locale: string) {
  const viewer = await viewerOrSignIn(locale);
  await markAllRead(getDb(), viewer.userId);
  refresh();
}
