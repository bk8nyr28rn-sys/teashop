import { Suspense } from "react";
import Link from "next/link";
import { getDb } from "@/db";
import { format, getDictionary, getLocale } from "@/i18n/dictionaries";
import { requireArea } from "@/lib/dal";
import { can } from "@/lib/permissions";
import { listFeed } from "@/lib/community";
import { listCommunities } from "@/lib/communities";
import { listBoard } from "@/lib/announcements";
import { AnnouncementBoard } from "@/components/announcement-board";
import { Avatar } from "@/components/avatar";
import { Icon } from "@/components/icons";
import { PostCard } from "@/components/post-card";
import { ui } from "@/components/ui";
import { InvitePanel } from "./invite-panel";

export default async function HomePage() {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<p className={ui.muted}>{dict.common.loading}</p>}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  const { userId, profile } = await requireArea(locale, "member");
  const t = dict.home;
  const [feed, communities, board] = await Promise.all([
    listFeed(getDb(), userId),
    listCommunities(getDb(), userId),
    listBoard(getDb(), userId, 3),
  ]);
  // Codes open a community the inviter is in; admins may invite to any.
  const invitable = communities
    .filter((c) => c.kind !== "interest" && (c.role || profile.role === "admin"))
    .map((c) => ({ id: c.id, name: c.name[locale] ?? c.name.en }));
  const name = profile.displayName ?? profile.handle ?? "";

  return (
    <div className="space-y-8">
      <header className="flex items-center gap-3">
        <Avatar name={profile.handle} size={48} />
        <div>
          <h1 className={ui.h1}>{format(t.title, { name })}</h1>
          <p className={ui.muted}>{format(t.trust, { level: profile.trustLevel })}</p>
        </div>
      </header>

      {board.length > 0 && (
        <section className="space-y-3">
          <h2 className={ui.h2}>{dict.announcements.boardTitle}</h2>
          <AnnouncementBoard items={board} locale={locale} dict={dict} compact />
        </section>
      )}

      <section className="space-y-3">
        <h2 className={ui.h2}>{t.feedTitle}</h2>
        {feed.length === 0 ? (
          <div className={`${ui.panel} flex flex-col items-start gap-3`}>
            <p className={ui.muted}>{t.feedEmpty}</p>
            <Link href={`/${locale}/circles`} className={ui.buttonGhost}>
              <Icon name="circles" className="size-4" />
              {dict.nav.circles}
            </Link>
          </div>
        ) : (
          <ul className="grid gap-3">
            {feed.map((p) => (
              <li key={p.id}>
                <PostCard
                  post={{ ...p, circleName: p.circleName[locale] ?? p.circleName.en }}
                  href={`/${locale}/c/${p.circleSlug}/p/${p.id}`}
                  locale={locale}
                  dict={dict}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="invite" className={`${ui.card} space-y-2 scroll-mt-20`}>
        <h2 className={ui.h2}>{t.inviteTitle}</h2>
        <p className={ui.muted}>{t.inviteBody}</p>
        {can(profile, "createInvite") ? (
          <InvitePanel locale={locale} t={t} communities={invitable} />
        ) : (
          <p className={ui.muted}>{t.inviteLocked}</p>
        )}
      </section>
    </div>
  );
}
