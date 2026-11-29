import { Suspense } from "react";
import Link from "next/link";
import { getDb } from "@/db";
import { format, getDictionary, getLocale } from "@/i18n/dictionaries";
import { requireArea } from "@/lib/dal";
import { getAnnouncement, listAllAnnouncements, localized } from "@/lib/announcements";
import { ugc } from "@/lib/content-lang";
import { listAllCommunities } from "@/lib/community-admin";
import { ui } from "@/components/ui";
import { archiveAnnouncementAction } from "../actions";
import { AnnouncementForm } from "../forms";

type Props = PageProps<"/[locale]/admin/announcements">;

export default async function AdminAnnouncementsPage({ searchParams }: Props) {
  const dict = await getDictionary();
  const t = dict.console.announcements;
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className={ui.h1}>{t.title}</h1>
        <p className={ui.muted}>{t.intro}</p>
      </header>
      <Suspense fallback={<p className={ui.muted}>{dict.common.loading}</p>}>
        <Announcements searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Announcements({ searchParams }: Pick<Props, "searchParams">) {
  const [locale, dict, sp] = await Promise.all([getLocale(), getDictionary(), searchParams]);
  await requireArea(locale, "admin");
  const t = dict.console.announcements;
  const db = getDb();
  const editId = typeof sp.edit === "string" ? sp.edit : null;
  const [all, editing, communities] = await Promise.all([
    listAllAnnouncements(db),
    editId ? getAnnouncement(db, editId) : null,
    listAllCommunities(db),
  ]);
  const name = (n: { en: string; zh?: string }) => n[locale] ?? n.en;
  const audiences = communities.filter((c) => !c.archivedAt).map((c) => ({ id: c.id, name: name(c.name) }));
  const dt = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="space-y-8">
      {sp.saved === "1" && <p className={ui.success}>{t.saved}</p>}
      <section className={`${ui.card} space-y-3`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className={ui.h2}>{editing ? t.editTitle : t.newTitle}</h2>
          {editing && (
            <Link href={`/${locale}/admin/announcements`} className="text-sm text-muted hover:text-ink">
              {t.cancel}
            </Link>
          )}
        </div>
        <AnnouncementForm
          key={editing?.id ?? "new"}
          locale={locale}
          t={t}
          id={editing?.id ?? null}
          audiences={audiences}
          initial={
            editing
              ? {
                  title_zh: editing.title.zh ?? "",
                  body_zh: editing.body.zh ?? "",
                  title_en: editing.title.en ?? "",
                  body_en: editing.body.en ?? "",
                  pinned: editing.pinned,
                  endsAt: editing.endsAt?.toISOString() ?? null,
                  communityId: editing.communityId,
                }
              : undefined
          }
        />
      </section>

      <section className="space-y-3">
        <h2 className={ui.h2}>{t.listTitle}</h2>
        {all.length === 0 && <p className={ui.muted}>{t.empty}</p>}
        <ul className="space-y-3">
          {all.map((a) => {
            const text = localized(a, locale);
            const expired = a.expired;
            const status = a.archivedAt ? t.archivedBadge : expired ? t.expiredBadge : t.liveBadge;
            return (
              <li key={a.id} className={`${ui.card} space-y-2`} data-testid="admin-announcement">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={a.archivedAt || expired ? ui.badge : ui.badgeSuccess}>{status}</span>
                  {a.pinned && <span className={ui.badgeAccent}>{t.pinnedBadge}</span>}
                  <span className={ui.badge} data-testid="announcement-audience">
                    {a.audienceName ? format(t.audienceOnly, { name: name(a.audienceName) }) : t.everyoneBadge}
                  </span>
                  <span className="text-xs text-muted">{dt.format(a.createdAt)}</span>
                  {Object.keys(a.title).map((l) => (
                    <span key={l} className={ui.badge} translate="no">
                      {l === "zh" ? "中" : "EN"}
                    </span>
                  ))}
                </div>
                <h3 lang={text.lang} className="font-semibold break-words">
                  {text.title}
                </h3>
                <p {...ugc(text.body)} className="line-clamp-3 whitespace-pre-wrap break-words text-sm text-muted">
                  {text.body}
                </p>
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <Link href={`/${locale}/admin/announcements?edit=${a.id}`} className={ui.link}>
                    {t.edit}
                  </Link>
                  <form action={archiveAnnouncementAction.bind(null, locale, a.id, !a.archivedAt)}>
                    <button className="text-muted hover:text-ink">{a.archivedAt ? t.restore : t.archive}</button>
                  </form>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
