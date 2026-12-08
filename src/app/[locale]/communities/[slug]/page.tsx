import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { format, getDictionary, getLocale } from "@/i18n/dictionaries";
import { moderationLock, requireArea } from "@/lib/dal";
import { flagFor } from "@/lib/appearance-server";
import { FlagTheme } from "@/components/flag-theme";
import {
  COMMUNITY_ANSWER_MAX,
  COMMUNITY_ANSWER_MIN,
  getCommunity,
  listCommunityApplications,
  listCommunityCircles,
  listCommunityPosts,
} from "@/lib/communities";
import { ugc } from "@/lib/content-lang";
import { can } from "@/lib/permissions";
import { Avatar } from "@/components/avatar";
import { Handle } from "@/components/handle";
import { Icon } from "@/components/icons";
import { ModGate } from "@/components/mod-gate";
import { PostCard } from "@/components/post-card";
import { ui } from "@/components/ui";
import { decideCommunityAppAction, joinInterestAction, leaveInterestAction } from "../actions";
import { ApplyForm, CommunityInviteForm, RedeemCodeForm } from "../forms";

type Props = PageProps<"/[locale]/communities/[slug]">;

export default async function CommunityPage({ params }: Props) {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<p className={ui.muted}>{dict.common.loading}</p>}>
      <CommunityView params={params} />
    </Suspense>
  );
}

async function CommunityView({ params }: Pick<Props, "params">) {
  const [{ slug }, locale, dict] = await Promise.all([params, getLocale(), getDictionary()]);
  const viewer = await requireArea(locale, "member");
  const db = getDb();
  const view = await getCommunity(db, viewer, slug);
  if (!view) notFound();
  const { community: c } = view;
  const t = dict.communities;
  const name = c.name[locale] ?? c.name.en;
  const flag = await flagFor(c.slug);
  // Members who joined before consent was asked for confirm it the first time they join or apply again.
  const needsConsent = !viewer.profile.sensitiveConsentAt;

  const header = (
    <header className="flag-head space-y-2" data-testid="community-head">
      {flag && <FlagTheme slug={flag} />}
      <Link href={`/${locale}/circles`} className={ui.quietLink}>
        ← {t.back}
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className={ui.h1}>{name}</h1>
        {view.role && <span className={ui.badgeSuccess}>{view.role === "moderator" ? t.moderator : t.member}</span>}
        {!view.role && view.pendingApplication && <span className={ui.badgeAccent}>{t.pending}</span>}
      </div>
      <p className={ui.muted}>{c.description[locale] ?? c.description.en}</p>
    </header>
  );

  // Interest communities: join with one click, no review, no codes.
  if (!view.canSee && c.kind === "interest") {
    return (
      <div className="space-y-6">
        {header}
        <section className={`${ui.card} space-y-3`} data-testid="community-locked">
          <p className={ui.muted}>{t.interestLocked}</p>
          <form action={joinInterestAction.bind(null, locale, c.id)}>
            <button className={ui.button}>{t.join}</button>
          </form>
        </section>
      </div>
    );
  }

  if (!view.canSee) {
    const conflict = view.identityConflict;
    const conflictName = conflict ? (conflict.name[locale] ?? conflict.name.en) : "";
    return (
      <div className="space-y-6">
        {header}
        <section className={`${ui.card} space-y-4`} data-testid="community-locked">
          <p className="flex items-center gap-2 text-sm">
            <Icon name="lock" className="size-4" />
            {format(t.locked, { name })}
          </p>
          {view.pendingApplication ? (
            <p className={ui.notice}>{t.applyingNote}</p>
          ) : conflict?.pending ? (
            <p className={ui.notice}>{format(t.identityPending, { name: conflictName })}</p>
          ) : (
            <>
              {conflict && <p className={ui.notice}>{format(t.identityTaken, { name: conflictName })}</p>}
              <ApplyForm
                locale={locale}
                communityId={c.id}
                t={t}
                leaving={conflict ? { id: conflict.id, name: conflictName } : null}
                consent={needsConsent ? dict.common : null}
                hint={format(t.applyHint, { min: COMMUNITY_ANSWER_MIN, max: COMMUNITY_ANSWER_MAX })}
              />
            </>
          )}
        </section>
        <section className={ui.card}>
          <RedeemCodeForm locale={locale} t={t} consent={needsConsent ? dict.common : null} />
        </section>
      </div>
    );
  }

  const lock = view.moderatorPending ? (moderationLock(viewer) ?? "verify") : null;
  const [topics, posts, applications] = await Promise.all([
    listCommunityCircles(db, c.id),
    listCommunityPosts(db, c.id, viewer.userId),
    // Moderators see applications only after two-step verification in this session.
    view.isModerator ? listCommunityApplications(db, { communityIds: [c.id] }) : Promise.resolve([]),
  ]);
  const canInvite = viewer.profile.role === "admin" || (!!view.role && can(viewer.profile, "createInvite"));
  const dt = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

  return (
    <div className="space-y-6">
      {header}
      {view.moderators.length > 0 && (
        <p className="text-sm text-muted">
          {format(t.moderators, { list: "" })}
          {view.moderators.map((h, i) => (
            <span key={h}>
              {i > 0 && " "}
              <Handle>{h}</Handle>
            </span>
          ))}
        </p>
      )}
      <p className={`${ui.notice} flex items-center gap-2`}>
        <Icon name="lock" className="size-4" />
        {format(t.membersOnly, { name })}
      </p>

      {lock && (
        <ModGate lock={lock} locale={locale} next={`/${locale}/communities/${c.path}`} t={dict.common.modGate} />
      )}
      {view.isModerator && (
        <section className="space-y-3" data-testid="community-review">
          <h2 className={ui.h2}>{t.reviewTitle}</h2>
          {applications.length === 0 ? (
            <p className={ui.muted}>{t.reviewEmpty}</p>
          ) : (
            applications.map((a) => (
              <article key={a.id} className={`${ui.card} space-y-3`} data-testid="community-application">
                <div className="flex items-center gap-3">
                  <Avatar name={a.handle} size={36} />
                  <div className="text-sm">
                    <p className="font-semibold">
                      <Handle>{a.handle ?? "?"}</Handle>
                    </p>
                    <p className="text-muted">
                      {dt.format(a.createdAt)}
                      {a.switchFromName &&
                        ` · ${format(t.switchFrom, { name: a.switchFromName[locale] ?? a.switchFromName.en })}`}
                    </p>
                  </div>
                </div>
                <p {...ugc(a.answer)} className="whitespace-pre-wrap break-words text-sm">
                  {a.answer}
                </p>
                <div className="flex gap-3">
                  <form action={decideCommunityAppAction.bind(null, locale, a.id, "approved")}>
                    <button className={ui.button}>{t.approve}</button>
                  </form>
                  <form action={decideCommunityAppAction.bind(null, locale, a.id, "rejected")}>
                    <button className={ui.buttonGhost}>{t.decline}</button>
                  </form>
                </div>
              </article>
            ))
          )}
        </section>
      )}

      <section className="space-y-3">
        <h2 className={ui.h2}>{t.topicsTitle}</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {topics.map((x) => (
            <li key={x.id}>
              <Link href={`/${locale}/c/${x.slug}`} className={`${ui.cardLink} flex h-full flex-col gap-1`}>
                <h3 className="font-semibold">{x.name[locale] ?? x.name.en}</h3>
                <p className={ui.muted}>{x.description[locale] ?? x.description.en}</p>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className={ui.h2}>{t.latestTitle}</h2>
        {posts.length === 0 ? (
          <p className={ui.panel}>{t.noPosts}</p>
        ) : (
          <ul className="grid gap-3">
            {posts.map((p) => (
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

      {view.role && c.kind === "interest" && (
        <form action={leaveInterestAction.bind(null, locale, c.id)}>
          <button className="text-sm text-muted hover:text-danger pointer-coarse:min-h-10 pointer-coarse:px-2">
            {t.leave}
          </button>
        </form>
      )}

      {view.role && c.kind !== "interest" && (
        <section className={`${ui.card} space-y-2`} data-testid="community-invite">
          <h2 className={ui.h2}>{format(t.inviteTitle, { name })}</h2>
          <p className={ui.muted}>{format(t.inviteBody, { name })}</p>
          {canInvite ? (
            <CommunityInviteForm locale={locale} communityId={c.id} t={t} />
          ) : (
            <p className={ui.muted}>{t.inviteLocked}</p>
          )}
        </section>
      )}
    </div>
  );
}
