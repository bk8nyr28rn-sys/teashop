import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { protectedCommunitiesOf } from "@/lib/communities";
import { requireViewer } from "@/lib/dal";
import { ui } from "@/components/ui";
import { giveConsentAction, withdrawConsentAction } from "./actions";

/** Asked once of members who joined an LGBTQ community before consent was asked for. */
export default async function ConsentPage() {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<p className={ui.muted}>{dict.common.loading}</p>}>
      <Consent />
    </Suspense>
  );
}

async function Consent() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  const viewer = await requireViewer(locale);
  if (!viewer.needsConsent) redirect(`/${locale}/home`);
  const t = dict.consentPage;
  const communities = await protectedCommunitiesOf(getDb(), viewer.userId);
  return (
    <section className={`${ui.card} space-y-4`} data-testid="consent-page">
      <h1 className={ui.h1}>{t.title}</h1>
      <p>{t.body}</p>
      <ul className="flex flex-wrap gap-2">
        {communities.map((c) => (
          <li key={c.id} className={ui.badgeAccent}>
            {c.name[locale] ?? c.name.en}
          </li>
        ))}
      </ul>
      <p className="text-sm">{dict.common.consent.replace("{policy}", dict.common.privacyPolicy)}</p>
      <Link href={`/${locale}/privacy`} className="text-sm underline underline-offset-2">
        {dict.common.privacyLink}
      </Link>
      <div className="flex flex-wrap gap-3">
        <form action={giveConsentAction.bind(null, locale)}>
          <button className={ui.button}>{t.agree}</button>
        </form>
        <form action={withdrawConsentAction.bind(null, locale, "home")}>
          <button className={ui.buttonGhost}>{t.leave}</button>
        </form>
      </div>
      <p className="text-xs text-muted">{t.note}</p>
    </section>
  );
}
