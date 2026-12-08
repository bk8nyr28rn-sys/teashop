import { Suspense } from "react";
import Link from "next/link";
import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { circle, circleMember } from "@/db/schema";
import { format, getDictionary, getLocale } from "@/i18n/dictionaries";
import { requireArea } from "@/lib/dal";
import { getAppearance } from "@/lib/appearance-server";
import { hasFlag } from "@/lib/appearance";
import { FlagMark } from "@/components/flag";
import { listCommunities } from "@/lib/communities";
import { latestProposal } from "@/lib/community-admin";
import { circleJoinOutcome } from "@/lib/permissions";
import { Icon } from "@/components/icons";
import { ui } from "@/components/ui";
import { RedeemCodeForm } from "../communities/forms";

/** "Communities": the public square (open to every member) and the members-only communities. */
export default async function CommunitiesPage() {
  const dict = await getDictionary();
  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className={ui.h1}>{dict.circlesPage.title}</h1>
        <p className={ui.muted}>{dict.circlesPage.intro}</p>
      </header>
      <Suspense fallback={<p className={ui.muted}>{dict.common.loading}</p>}>
        <Overview />
      </Suspense>
    </div>
  );
}

async function Overview() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  const { userId, profile } = await requireArea(locale, "member");
  const t = dict.communities;
  const db = getDb();
  const [square, communities] = await Promise.all([
    db
      .select({ circle, membership: circleMember })
      .from(circle)
      .leftJoin(circleMember, and(eq(circleMember.circleId, circle.id), eq(circleMember.userId, userId)))
      .where(isNull(circle.communityId))
      .orderBy(circle.createdAt),
    listCommunities(db, userId),
  ]);
  const proposal = await latestProposal(db, userId);
  const mine = communities.filter((c) => c.role);
  // LGBTQ communities: the four orientation ones (one each) and trans & non-binary (in addition).
  const identityOthers = communities.filter((c) => !c.role && (c.kind === "identity" || c.kind === "gender"));
  const interestOthers = communities.filter((c) => !c.role && c.kind === "interest");
  const identityTaken = communities.some((c) => c.kind === "identity" && (c.role || c.pending));
  // Flags on LGBTQ community cards, unless this device uses the neutral appearance.
  const flags = (await getAppearance()) === "flags";
  const name = (c: { name: { en: string; zh?: string } }) => c.name[locale] ?? c.name.en;

  const communityCard = (c: (typeof communities)[number]) => {
    const badge = c.role
      ? [c.role === "moderator" ? t.moderator : t.member, ui.badgeSuccess]
      : c.pending
        ? [t.pending, ui.badgeAccent]
        : c.kind === "interest"
          ? [t.join, ui.badgeAccent]
          : c.kind === "identity" && identityTaken
            ? [t.oneOnly, ui.badge]
            : [t.apply, ui.badge];
    return (
      <li key={c.id}>
        <Link
          href={`/${locale}/communities/${c.path}`}
          className={`${ui.cardLink} flex h-full flex-col gap-2`}
          data-testid="community-card"
        >
          <div className="flex items-start justify-between gap-3">
            <h3 className="flex items-center gap-2 font-semibold">
              {flags && hasFlag(c.slug) && <FlagMark slug={c.slug} />}
              {name(c)}
            </h3>
            <span className={`${badge[1]} inline-flex items-center gap-1`}>
              {!c.role && c.kind !== "interest" && <Icon name="lock" className="size-3" />}
              {badge[0]}
            </span>
          </div>
          <p className={ui.muted}>{c.description[locale] ?? c.description.en}</p>
        </Link>
      </li>
    );
  };

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div>
          <h2 className={ui.h2}>🌍 {t.squareTitle}</h2>
          <p className="text-sm text-muted">{t.squareBody}</p>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {square.map(({ circle: c, membership }) => {
            const outcome = circleJoinOutcome(profile, c, membership);
            return (
              <li key={c.id}>
                <Link href={`/${locale}/c/${c.slug}`} className={`${ui.cardLink} flex h-full flex-col gap-2`}>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-semibold">{c.name[locale] ?? c.name.en}</h3>
                    <span className={`${ui.badge} inline-flex items-center gap-1`}>
                      {c.visibility !== "open" && <Icon name="lock" className="size-3" />}
                      {dict.home.visibility[c.visibility]}
                    </span>
                  </div>
                  <p className={`${ui.muted} flex-1`}>{c.description[locale] ?? c.description.en}</p>
                  <p>
                    <span className={outcome === "already-member" ? ui.badgeSuccess : ui.badgeAccent}>
                      {dict.home.outcome[outcome]}
                    </span>
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className={ui.h2}>🏠 {t.mineTitle}</h2>
          <p className="text-sm text-muted">{t.mineBody}</p>
        </div>
        {mine.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">{mine.map(communityCard)}</ul>
        ) : (
          <p className={ui.panel}>{t.mineEmpty}</p>
        )}
      </section>

      {identityOthers.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className={ui.h2}>
              {flags && "🏳️‍🌈 "}
              {t.identityTitle}
            </h2>
            <p className="text-sm text-muted">
              {t.identityBody} {t.othersBody}
            </p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2">{identityOthers.map(communityCard)}</ul>
          <RedeemCodeForm locale={locale} t={t} consent={profile.sensitiveConsentAt ? null : dict.common} />
        </section>
      )}

      <section className="space-y-3" data-testid="interest-section">
        <div>
          <h2 className={ui.h2}>✨ {t.interestTitle}</h2>
          <p className="text-sm text-muted">{t.interestBody}</p>
        </div>
        {interestOthers.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2">{interestOthers.map(communityCard)}</ul>
        )}
        {proposal && (
          <p className={proposal.status === "rejected" ? ui.notice : ui.panel} data-testid="proposal-status">
            {format(
              proposal.status === "pending"
                ? t.proposalPending
                : proposal.status === "approved"
                  ? t.proposalApproved
                  : t.proposalRejected,
              { name: proposal.name },
            )}
          </p>
        )}
        {proposal?.status !== "pending" && (
          <Link href={`/${locale}/communities/new`} className={`${ui.buttonGhost} inline-flex`}>
            {t.proposeCta}
          </Link>
        )}
      </section>
    </div>
  );
}
