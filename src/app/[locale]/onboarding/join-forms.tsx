"use client";

import Link from "next/link";
import { useActionState, type ReactNode } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import { ConsentField } from "@/components/consent-field";
import { FlagMark } from "@/components/flag";
import { ui } from "@/components/ui";
import { ANSWER_MAX, ANSWER_MIN, APPLICATION_QUESTIONS } from "@/lib/application-questions";
import { siteConfig } from "@/config/site";
import { redeemInviteAction, submitApplicationAction, type JoinFormState } from "./actions";

type T = Dictionary["onboarding"];

type Values = Record<string, string> | undefined;
/** Wording for the sensitive-data consent box (from the "common" dictionary). */
export type ConsentText = { consent: string; privacyPolicy: string };

/** "I'm 18+ and agree to the {terms} and the {guidelines}" with both as links (new tab keeps the form). */
function AgeAndTerms({ t, locale }: { t: T; locale: string }) {
  const parts = t.ageConfirm.replace("{age}", String(siteConfig.minimumAge)).split(/(\{terms\}|\{guidelines\})/);
  const link = (href: string, label: string) => (
    <Link href={`/${locale}/${href}`} target="_blank" rel="noopener" className="underline underline-offset-2">
      {label}
    </Link>
  );
  return parts.map((part, i) =>
    part === "{terms}" ? (
      <span key={i}>{link("terms", t.termsName)}</span>
    ) : part === "{guidelines}" ? (
      <span key={i}>{link("guidelines", t.guidelinesName)}</span>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

function IdentityFields({
  t,
  locale,
  defaultHandle,
  values,
}: {
  t: T;
  locale: string;
  defaultHandle?: string | null;
  values: Values;
}) {
  return (
    <>
      <div>
        <label className={ui.label}>
          {t.handleLabel}
          <input
            name="handle"
            required
            minLength={3}
            maxLength={20}
            pattern="[a-z0-9_]{3,20}"
            autoComplete="off"
            defaultValue={values?.handle ?? defaultHandle ?? ""}
            className={`${ui.input} mt-1`}
          />
        </label>
        <p className={ui.muted}>{t.handleHint}</p>
      </div>
      <label className="flex items-start gap-2 text-sm pointer-coarse:min-h-10">
        <input
          type="checkbox"
          name="ageConfirmed"
          required
          className="mt-1"
          defaultChecked={values?.ageConfirmed === "on"}
        />
        <span>
          <AgeAndTerms t={t} locale={locale} />
        </span>
      </label>
    </>
  );
}

function ErrorLine({ t, state }: { t: T; state: JoinFormState }) {
  return state?.error ? <p className={ui.error}>{t.errors[state.error]}</p> : null;
}

export function InviteForm({
  locale,
  t,
  defaultHandle,
  consent,
}: {
  locale: string;
  t: T;
  defaultHandle?: string | null;
  consent: ConsentText;
}) {
  const [state, action, pending] = useActionState(redeemInviteAction.bind(null, locale), undefined);
  return (
    <form action={action} className={`${ui.card} space-y-3`}>
      <h2 className={ui.h2}>{t.inviteTitle}</h2>
      <p className={ui.muted}>{t.inviteNote}</p>
      <label className={ui.label}>
        {t.inviteLabel}
        <input
          name="code"
          required
          autoComplete="off"
          placeholder="XXXXX-XXXXX"
          defaultValue={state?.values?.code ?? ""}
          className={`${ui.input} mt-1 uppercase tracking-widest`}
        />
      </label>
      <IdentityFields locale={locale} t={t} defaultHandle={defaultHandle} values={state?.values} />
      {/* Most codes open an LGBTQ community; the server asks for it only when the code does. */}
      <ConsentField
        locale={locale}
        text={consent.consent}
        policyLabel={consent.privacyPolicy}
        defaultChecked={state?.values?.sensitiveConsent === "on"}
      />
      <ErrorLine t={t} state={state} />
      <button className={ui.button} disabled={pending}>
        {t.inviteSubmit}
      </button>
    </form>
  );
}

export type CommunityChoice = {
  id: string;
  kind: "identity" | "gender" | "interest";
  name: string;
  description: string;
  /** Flag to show, or null (no flag, or neutral appearance on this device). */
  flag: string | null;
};

/**
 * At most one orientation community, plus the trans & non-binary community if it
 * fits — at least one in total (checked on the server). Interest communities are
 * joined freely after approval.
 */
function CommunityPicker({ t, communities, values }: { t: T; communities: CommunityChoice[]; values: Values }) {
  const label = (c: CommunityChoice, input: ReactNode) => (
    <label key={c.id} className="flex items-start gap-2 text-sm pointer-coarse:min-h-10">
      {input}
      {c.flag && <FlagMark slug={c.flag} size="sm" />}
      <span>
        <span className="font-medium">{c.name}</span> <span className="text-muted">{c.description}</span>
      </span>
    </label>
  );
  return (
    <fieldset className="space-y-2" data-testid="community-picker">
      <legend className="font-semibold">{t.communitiesTitle}</legend>
      <p className={ui.muted}>{t.communitiesIntro}</p>
      <p className="text-sm font-medium">{t.orientationLabel}</p>
      {communities
        .filter((c) => c.kind === "identity")
        .map((c) =>
          label(
            c,
            <input
              type="radio"
              name="identity"
              value={c.id}
              defaultChecked={values?.identity === c.id}
              className="mt-1"
            />,
          ),
        )}
      <p className="pt-2 text-sm font-medium">{t.genderLabel}</p>
      {communities
        .filter((c) => c.kind === "gender")
        .map((c) =>
          label(
            c,
            <input
              type="checkbox"
              name="gender"
              value={c.id}
              defaultChecked={values?.gender === c.id}
              className="mt-1"
              data-testid="gender-choice"
            />,
          ),
        )}
    </fieldset>
  );
}

export function ApplicationForm({
  locale,
  t,
  defaultHandle,
  communities,
  consent,
}: {
  locale: string;
  t: T;
  defaultHandle?: string | null;
  communities: CommunityChoice[];
  consent: ConsentText;
}) {
  const [state, action, pending] = useActionState(submitApplicationAction.bind(null, locale), undefined);
  const hint = t.answerHint.replace("{min}", String(ANSWER_MIN)).replace("{max}", String(ANSWER_MAX));
  return (
    <form action={action} className={`${ui.card} space-y-3`}>
      <h2 className={ui.h2}>{t.applyTitle}</h2>
      <p className={ui.muted}>{t.applyIntro}</p>
      <CommunityPicker t={t} communities={communities} values={state?.values} />
      {APPLICATION_QUESTIONS.map((id) => (
        <label key={id} className={ui.label}>
          {t.questions[id]}
          <textarea
            name={`answer_${id}`}
            required
            minLength={ANSWER_MIN}
            maxLength={ANSWER_MAX}
            rows={3}
            defaultValue={state?.values?.[`answer_${id}`] ?? ""}
            className={`${ui.input} mt-1`}
          />
          <span className="text-xs font-normal text-muted">{hint}</span>
        </label>
      ))}
      <IdentityFields locale={locale} t={t} defaultHandle={defaultHandle} values={state?.values} />
      <ConsentField
        locale={locale}
        text={consent.consent}
        policyLabel={consent.privacyPolicy}
        defaultChecked={state?.values?.sensitiveConsent === "on"}
        required
      />
      <ErrorLine t={t} state={state} />
      <button className={ui.button} disabled={pending}>
        {t.applySubmit}
      </button>
    </form>
  );
}
