import { Suspense } from "react";
import Link from "next/link";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { requireArea } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { ui } from "@/components/ui";
import { ProposeForm } from "../forms";

/** Members propose a new interest community; an admin reviews it. */
export default async function ProposeCommunityPage() {
  const dict = await getDictionary();
  return (
    <div className="space-y-6">
      <Suspense fallback={<p className={ui.muted}>{dict.common.loading}</p>}>
        <Propose />
      </Suspense>
    </div>
  );
}

async function Propose() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  const { profile } = await requireArea(locale, "member");
  const t = dict.communities;
  return (
    <div className="space-y-4">
      <Link href={`/${locale}/circles`} className="text-sm text-muted hover:text-ink">
        ← {t.back}
      </Link>
      <h1 className={ui.h1}>{t.proposeTitle}</h1>
      <p className={ui.muted}>{t.proposeIntro}</p>
      <section className={ui.card}>
        {can(profile, "post") ? <ProposeForm locale={locale} t={t} /> : <p className={ui.muted}>{t.proposeLocked}</p>}
      </section>
    </div>
  );
}
