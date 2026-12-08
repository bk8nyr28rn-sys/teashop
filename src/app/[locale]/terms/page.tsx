import type { Metadata } from "next";
import { siteConfig } from "@/config/site";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { PolicyDocument } from "@/components/policy-document";

/** Terms of service. Mirrors what the code does (payments, moderation, deletion); lawyer review before launch. */
export async function generateMetadata(): Promise<Metadata> {
  const dict = await getDictionary();
  return { title: dict.terms.title };
}

export default async function TermsPage() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  return <PolicyDocument t={dict.terms} locale={locale} updated={siteConfig.termsUpdated} testId="terms" />;
}
