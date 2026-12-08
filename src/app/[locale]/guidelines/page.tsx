import type { Metadata } from "next";
import { siteConfig } from "@/config/site";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { PolicyDocument } from "@/components/policy-document";

/** Community guidelines: what moderators enforce. Readable before joining. */
export async function generateMetadata(): Promise<Metadata> {
  const dict = await getDictionary();
  return { title: dict.guidelines.title };
}

export default async function GuidelinesPage() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  return <PolicyDocument t={dict.guidelines} locale={locale} updated={siteConfig.termsUpdated} testId="guidelines" />;
}
