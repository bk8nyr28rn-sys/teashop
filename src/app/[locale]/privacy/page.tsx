import type { Metadata } from "next";
import { Fragment } from "react";
import { siteConfig } from "@/config/site";
import { format, getDictionary, getLocale } from "@/i18n/dictionaries";
import { ui } from "@/components/ui";

/**
 * Privacy policy. The facts here mirror the code (retention periods come from
 * lib/retention.ts, notifications from lib/notifications.ts): change both together.
 * Have it reviewed by a lawyer before public launch.
 */
export async function generateMetadata(): Promise<Metadata> {
  const dict = await getDictionary();
  return { title: dict.privacy.title };
}

/** "**bold** rest" → <strong>bold</strong> rest */
function rich(text: string) {
  return text
    .split(/\*\*(.+?)\*\*/g)
    .map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : <Fragment key={i}>{part}</Fragment>));
}

export default async function PrivacyPage() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  const t = dict.privacy;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(new Date(siteConfig.privacyUpdated));
  return (
    <article className="space-y-6" data-testid="privacy-policy">
      <header className="space-y-2">
        <h1 className={ui.h1}>{t.title}</h1>
        <p className="text-xs text-muted">{format(t.updated, { date })}</p>
        <p className={ui.notice}>{t.beta}</p>
        <p>{t.intro}</p>
      </header>
      {t.sections.map((section) => (
        <section key={section.h} className={`${ui.card} space-y-2`}>
          <h2 className={ui.h2}>{section.h}</h2>
          <ul className="space-y-2 text-sm">
            {section.items.map((item) => (
              <li key={item} className="flex gap-2">
                <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                <span>{rich(item.replace("{contact}", siteConfig.privacyContact))}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </article>
  );
}
