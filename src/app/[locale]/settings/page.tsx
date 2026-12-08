import { Suspense } from "react";
import Link from "next/link";
import { Handle } from "@/components/handle";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { getDb } from "@/db";
import { isFreshSession, requireViewer } from "@/lib/dal";
import { listBlocked } from "@/lib/community";
import { withdrawConsentAction } from "../consent/actions";
import { reauthenticateAction, unblockAction } from "./actions";
import { LanguagePicker } from "@/components/locale-switcher";
import { AppearanceSwitch } from "@/components/appearance-switch";
import { ui } from "@/components/ui";
import { DeleteAccountForm, PronounsForm, SignOutOthersForm } from "./forms";

type Props = PageProps<"/[locale]/settings">;

export default async function SettingsPage({ searchParams }: Props) {
  const dict = await getDictionary();
  return (
    <div className="space-y-6">
      <h1 className={ui.h1}>{dict.settings.title}</h1>
      <Suspense fallback={<p className={ui.muted}>{dict.common.loading}</p>}>
        <Settings searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Settings({ searchParams }: Pick<Props, "searchParams">) {
  const [locale, dict, sp] = await Promise.all([getLocale(), getDictionary(), searchParams]);
  // Any signed-in user, including suspended ones, may manage or delete their account.
  const viewer = await requireViewer(locale);
  const t = dict.settings;
  const blocked = viewer.profile.status === "approved" ? await listBlocked(getDb(), viewer.userId) : [];
  const consentWithdrawn = sp.consent === "withdrawn";

  return (
    <div className="space-y-6">
      <section className={`${ui.card} space-y-2`}>
        <h2 className={ui.h2}>{t.accountTitle}</h2>
        <dl className="space-y-1 text-sm">
          <div>
            <dt className={ui.muted}>{t.handle}</dt>
            <dd>{viewer.profile.handle ? <Handle>{viewer.profile.handle}</Handle> : "—"}</dd>
          </div>
          <div>
            <dt className={ui.muted}>{t.email}</dt>
            <dd>{viewer.email}</dd>
          </div>
        </dl>
        {viewer.staffMfa !== null && (
          <Link
            href={`/${locale}/settings/security`}
            className="text-sm text-accent underline pointer-coarse:inline-flex pointer-coarse:min-h-10 pointer-coarse:items-center"
          >
            {t.securityLink}
          </Link>
        )}
      </section>

      <section className={`${ui.card} space-y-3`} data-testid="language-settings">
        <h2 className={ui.h2}>{t.languageTitle}</h2>
        <p className={ui.muted}>{t.languageBody}</p>
        <LanguagePicker current={locale} label={t.languageTitle} />
        <div className={`${ui.panel} space-y-1 text-sm`}>
          <p>{t.translateTip}</p>
          <p className="text-xs text-muted">{t.translatePrivacy}</p>
        </div>
      </section>

      {viewer.profile.status === "approved" && (
        <section className={`${ui.card} space-y-3`} data-testid="pronouns-settings">
          <h2 className={ui.h2}>{dict.pronouns.title}</h2>
          <p className={ui.muted}>{dict.pronouns.intro}</p>
          <PronounsForm locale={locale} t={dict.pronouns} current={viewer.profile.pronouns} />
        </section>
      )}

      <section className={`${ui.card} space-y-3`} data-testid="appearance-settings">
        <h2 className={ui.h2}>{dict.appearance.title}</h2>
        <AppearanceSwitch t={dict.appearance} compact />
        <p className="text-xs text-muted">{dict.quickExit.hint}</p>
      </section>

      {viewer.profile.status === "approved" && (
        <section className={`${ui.card} space-y-3`} data-testid="blocked-settings">
          <h2 className={ui.h2}>{t.blockedTitle}</h2>
          <p className={ui.muted}>{t.blockedIntro}</p>
          {blocked.length === 0 ? (
            <p className="text-sm text-muted">{t.blockedEmpty}</p>
          ) : (
            <ul className="space-y-2">
              {blocked.map((b) => (
                <li key={b.handle} className="flex items-center justify-between gap-3 text-sm">
                  <Handle>{b.handle ?? "?"}</Handle>
                  <form action={unblockAction.bind(null, locale, b.handle ?? "")}>
                    <button className={ui.buttonSmall}>{t.unblock}</button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className={`${ui.card} space-y-3`} data-testid="consent-settings">
        <h2 className={ui.h2}>{t.consentTitle}</h2>
        {viewer.profile.sensitiveConsentAt ? (
          <>
            <p className="text-sm">
              {t.consentGiven.replace(
                "{date}",
                new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(viewer.profile.sensitiveConsentAt),
              )}
            </p>
            <details className="text-sm">
              <summary className="cursor-pointer text-muted hover:text-ink pointer-coarse:py-2.5">
                {t.consentWithdraw}
              </summary>
              <form action={withdrawConsentAction.bind(null, locale, "settings")} className="mt-2 space-y-2">
                <p className="text-xs text-muted">{t.consentWithdrawNote}</p>
                <button className={ui.buttonGhost}>{t.consentWithdrawConfirm}</button>
              </form>
            </details>
          </>
        ) : (
          <p className="text-sm text-muted">{t.consentNone}</p>
        )}
        {consentWithdrawn && <p className={ui.success}>{t.consentWithdrawn}</p>}
      </section>

      <section className={`${ui.card} space-y-3`} data-testid="export-settings">
        <h2 className={ui.h2}>{t.exportTitle}</h2>
        <p className={ui.muted}>{t.exportBody}</p>
        {isFreshSession(viewer) ? (
          // A plain GET form: the browser downloads the JSON file (no client-side navigation).
          <form method="get" action="/api/account/export">
            <button className={ui.buttonGhost} data-testid="export-download">
              {t.exportButton}
            </button>
          </form>
        ) : (
          <form action={reauthenticateAction.bind(null, locale)} className="space-y-2">
            <p className="text-xs text-muted">{t.exportNeedsFresh}</p>
            <button className={ui.buttonGhost}>{t.signInAgain}</button>
          </form>
        )}
      </section>

      <section className={`${ui.card} space-y-2`}>
        <h2 className={ui.h2}>{t.sessionsTitle}</h2>
        <p className={ui.muted}>{t.sessionsBody}</p>
        <SignOutOthersForm locale={locale} t={t} />
      </section>

      <section className="space-y-2 rounded-2xl border border-danger/40 bg-surface p-5">
        <h2 className={`${ui.h2} text-danger`}>{t.deleteTitle}</h2>
        <p className={ui.muted}>{t.deleteBody}</p>
        <DeleteAccountForm
          locale={locale}
          word={viewer.profile.handle ?? "DELETE"}
          fresh={isFreshSession(viewer)}
          t={t}
        />
      </section>
    </div>
  );
}
