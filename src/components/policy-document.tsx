import { Fragment } from "react";
import { siteConfig } from "@/config/site";
import { format } from "@/i18n/dictionaries";
import { ui } from "@/components/ui";

export type PolicyText = {
  title: string;
  updated: string;
  beta: string;
  intro: string;
  sections: { h: string; items: string[] }[];
};

/** "**bold** rest" → <strong>bold</strong> rest */
function rich(text: string) {
  return text
    .split(/\*\*(.+?)\*\*/g)
    .map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : <Fragment key={i}>{part}</Fragment>));
}

/** Privacy policy, terms and guidelines share one plain layout; `{contact}` becomes the real address. */
export function PolicyDocument({
  t,
  locale,
  updated,
  testId,
}: {
  t: PolicyText;
  locale: string;
  updated: string;
  testId: string;
}) {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(new Date(updated));
  return (
    <article className="space-y-6" data-testid={testId}>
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
                <span>{rich(item.replaceAll("{contact}", siteConfig.privacyContact))}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </article>
  );
}
