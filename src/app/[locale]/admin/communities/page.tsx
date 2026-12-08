import { Suspense } from "react";
import { getDb } from "@/db";
import { format, getDictionary, getLocale } from "@/i18n/dictionaries";
import { requireArea } from "@/lib/dal";
import { communityOverview, listCommunityApplications } from "@/lib/communities";
import { listPendingProposals } from "@/lib/community-admin";
import { ugc } from "@/lib/content-lang";
import { Handle } from "@/components/handle";
import { ui } from "@/components/ui";
import { decideCommunityAppAction } from "../../communities/actions";
import { declineProposalAction, removeCommunityModeratorAction, setCommunityClosedAction } from "../actions";
import { CommunityModeratorForm, CommunityTextForm, type CommunityTextDraft } from "../forms";

export default async function AdminCommunitiesPage() {
  const dict = await getDictionary();
  const t = dict.console.communities;
  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className={ui.h1}>{t.title}</h1>
        <p className={ui.muted}>{t.intro}</p>
      </header>
      <Suspense fallback={<p className={ui.muted}>{dict.common.loading}</p>}>
        <Proposals />
        <Applications />
        <AllCommunities />
      </Suspense>
    </div>
  );
}

const hasHan = (s: string) => /\p{Script=Han}/u.test(s);

/** Members' requests for new interest communities. The admin settles the final bilingual text. */
async function Proposals() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  await requireArea(locale, "admin");
  const t = dict.console.communities;
  const proposals = await listPendingProposals(getDb());
  const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  return (
    <section className="space-y-3" data-testid="community-proposals">
      <h2 className={ui.h2}>{t.proposalsTitle}</h2>
      <p className={ui.muted}>{t.proposalNote}</p>
      {proposals.length === 0 && <p className={ui.muted}>{t.proposalsEmpty}</p>}
      {proposals.map((p) => {
        const initial: CommunityTextDraft = hasHan(p.name)
          ? { nameZh: p.name, nameEn: "", descZh: p.description, descEn: "" }
          : { nameZh: "", nameEn: p.name, descZh: "", descEn: p.description };
        return (
          <article key={p.id} className={`${ui.card} space-y-3`} data-testid="community-proposal">
            <header className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium" {...ugc(p.name)}>
                {p.name}
              </span>
              <span className={ui.muted}>
                <Handle>{p.handle ?? "?"}</Handle> · {dateFmt.format(p.createdAt)}
              </span>
            </header>
            {p.reason && (
              <p className="text-sm">
                <span className="font-medium">{t.reasonLabel}：</span>
                <span {...ugc(p.reason)} className="whitespace-pre-wrap break-words">
                  {p.reason}
                </span>
              </p>
            )}
            <CommunityTextForm
              locale={locale}
              t={t}
              mode="approve"
              targetId={p.id}
              initial={initial}
              submitLabel={t.approve}
            />
            <form action={declineProposalAction.bind(null, locale, p.id)}>
              <button className={ui.buttonGhost}>{t.decline}</button>
            </form>
          </article>
        );
      })}
    </section>
  );
}

/** Existing members asking to join (or switch to) an LGBTQ community. */
async function Applications() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  await requireArea(locale, "admin");
  const t = dict.console.community;
  const ct = dict.communities;
  const apps = await listCommunityApplications(getDb(), "all");
  const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const name = (n: { en: string; zh?: string }) => n[locale] ?? n.en;
  return (
    <section className="space-y-3" data-testid="community-apps">
      <h2 className={ui.h2}>{t.communityAppsTitle}</h2>
      <p className={ui.muted}>{t.communityAppsNote}</p>
      {apps.length === 0 && <p className={ui.muted}>{t.communityAppsEmpty}</p>}
      {apps.map((a) => (
        <article key={a.id} className={`${ui.card} space-y-2`} data-testid="community-application">
          <header className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">
              <Handle>{a.handle ?? "?"}</Handle>
            </span>
            <span className={ui.badgeAccent}>{name(a.communityName)}</span>
            {a.switchFromName && (
              <span className={ui.muted}>{format(ct.switchFrom, { name: name(a.switchFromName) })}</span>
            )}
            <span className={ui.muted}>{dateFmt.format(a.createdAt)}</span>
          </header>
          <p {...ugc(a.answer)} className="whitespace-pre-wrap break-words text-sm">
            {a.answer}
          </p>
          <div className="flex gap-3">
            <form action={decideCommunityAppAction.bind(null, locale, a.id, "approved")}>
              <button className={ui.button}>{ct.approve}</button>
            </form>
            <form action={decideCommunityAppAction.bind(null, locale, a.id, "rejected")}>
              <button className={ui.buttonGhost}>{ct.decline}</button>
            </form>
          </div>
        </article>
      ))}
    </section>
  );
}

/** Every community: numbers, moderators, text, and close/reopen for interest ones. */
async function AllCommunities() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  await requireArea(locale, "admin");
  const t = dict.console.communities;
  const mt = dict.console.community;
  const overview = await communityOverview(getDb());
  const name = (n: { en: string; zh?: string }) => n[locale] ?? n.en;
  return (
    <div className="space-y-8">
      <section className={`${ui.card} space-y-3`} data-testid="community-create">
        <h2 className={ui.h2}>{t.createTitle}</h2>
        <CommunityTextForm locale={locale} t={t} mode="create" submitLabel={t.create} />
      </section>

      <section className="space-y-3" data-testid="communities-admin">
        <h2 className={ui.h2}>{t.allTitle}</h2>
        <p className={ui.muted}>{mt.moderatorHint}</p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {overview.map((c) => (
            <li
              key={c.id}
              className={`${ui.card} space-y-2 ${c.archivedAt ? "opacity-70" : ""}`}
              data-testid="admin-community"
              data-slug={c.slug}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="flex flex-wrap items-center gap-2 font-semibold">
                  {name(c.name)}
                  <span className={c.kind !== "interest" ? ui.badgeAccent : ui.badge}>
                    {c.kind !== "interest" ? t.lgbtqBadge : t.interestBadge}
                  </span>
                  {c.archivedAt && <span className={ui.badge}>{t.closedBadge}</span>}
                </h3>
                <span className="text-xs text-muted">
                  {format(mt.members, { n: c.members })}
                  {c.pending > 0 && ` · ${format(mt.pendingApps, { n: c.pending })}`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {c.moderators.length === 0 && <span className={ui.muted}>{mt.noModerators}</span>}
                {c.moderators.map(({ handle: h, mfaReady }) => (
                  <form key={h} action={removeCommunityModeratorAction.bind(null, locale, c.id, h)}>
                    <span
                      className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1"
                      data-testid="admin-moderator"
                      data-mfa={mfaReady ? "on" : "off"}
                    >
                      <Handle>{h}</Handle>
                      {!mfaReady && (
                        <span className="text-xs text-warn" title={mt.moderatorNoMfaTitle}>
                          · {mt.moderatorNoMfa}
                        </span>
                      )}
                      <button
                        className="-my-1 grid size-6 place-items-center rounded-full text-muted hover:text-danger pointer-coarse:size-10"
                        aria-label={mt.removeModerator}
                        title={mt.removeModerator}
                      >
                        ×
                      </button>
                    </span>
                  </form>
                ))}
              </div>
              <CommunityModeratorForm locale={locale} communityId={c.id} t={mt} />
              <details className="text-sm">
                <summary className="cursor-pointer text-muted hover:text-ink pointer-coarse:py-2.5">{t.edit}</summary>
                <div className="mt-3">
                  <CommunityTextForm
                    locale={locale}
                    t={t}
                    mode="edit"
                    targetId={c.id}
                    initial={{
                      nameZh: c.name.zh ?? "",
                      nameEn: c.name.en,
                      descZh: c.description.zh ?? "",
                      descEn: c.description.en,
                    }}
                    submitLabel={t.save}
                  />
                </div>
              </details>
              {c.kind === "interest" && (
                <form
                  action={setCommunityClosedAction.bind(null, locale, c.id, !c.archivedAt)}
                  className="flex flex-wrap items-center gap-3 text-sm"
                >
                  <button
                    className={c.archivedAt ? ui.buttonGhost : "text-muted hover:text-danger pointer-coarse:min-h-10"}
                  >
                    {c.archivedAt ? t.reopen : t.close}
                  </button>
                  {!c.archivedAt && <span className="text-xs text-muted">{t.closeNote}</span>}
                </form>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
