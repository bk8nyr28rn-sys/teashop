"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { hasLocale } from "@/i18n/config";
import { giveSensitiveConsent, withdrawSensitiveConsent } from "@/lib/communities";
import { getViewer } from "@/lib/dal";

async function viewerOrSignIn(locale: string) {
  if (!hasLocale(locale)) throw new Error("Unsupported locale");
  const viewer = await getViewer();
  if (!viewer) redirect(`/${locale}/sign-in`);
  return viewer;
}

export async function giveConsentAction(locale: string) {
  const viewer = await viewerOrSignIn(locale);
  await giveSensitiveConsent(getDb(), viewer.userId);
  redirect(`/${locale}/home`);
}

/** Declining (or withdrawing later in Settings): leave every LGBTQ community. */
export async function withdrawConsentAction(locale: string, back: "home" | "settings") {
  const viewer = await viewerOrSignIn(locale);
  await withdrawSensitiveConsent(getDb(), viewer.userId);
  redirect(`/${locale}/${back === "settings" ? "settings?consent=withdrawn" : "home"}`);
}
