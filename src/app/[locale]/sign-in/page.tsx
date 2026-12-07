import Link from "next/link";
import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { ui } from "@/components/ui";
import { AppearanceSwitch } from "@/components/appearance-switch";
import { SignInForm } from "./sign-in-form";

export async function generateMetadata(): Promise<Metadata> {
  const dict = await getDictionary();
  return { title: dict.common.signIn };
}

export default async function SignInPage() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <div className="space-y-4">
      <div className={`${ui.card} space-y-4`}>
        <h1 className={ui.h1}>{dict.signIn.title}</h1>
        <p className={ui.muted}>{dict.signIn.intro}</p>
        <SignInForm locale={locale} t={dict.signIn} />
        <p className="text-xs text-muted">
          <Link href={`/${locale}/privacy`} className="underline underline-offset-2">
            {dict.common.privacyLink}
          </Link>
        </p>
      </div>
      <div className="px-1">
        <AppearanceSwitch t={dict.appearance} />
      </div>
    </div>
  );
}
