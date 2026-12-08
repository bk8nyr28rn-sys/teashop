import type { Metadata } from "next";
import { siteConfig } from "@/config/site";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { PolicyDocument } from "@/components/policy-document";

/**
 * Privacy policy. The facts here mirror the code (retention periods come from
 * lib/retention.ts, notifications from lib/notifications.ts): change both together.
 * Have it reviewed by a lawyer before public launch.
 */
export async function generateMetadata(): Promise<Metadata> {
  const dict = await getDictionary();
  return { title: dict.privacy.title };
}

export default async function PrivacyPage() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <PolicyDocument t={dict.privacy} locale={locale} updated={siteConfig.privacyUpdated} testId="privacy-policy" />
  );
}
