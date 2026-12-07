"use client";

import { useActionState } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import { ui } from "@/components/ui";
import { NoTranslate, formatRich } from "@/components/handle";
import { ConsentField } from "@/components/consent-field";
import {
  applyCommunityAction,
  createCommunityInviteAction,
  proposeCommunityAction,
  redeemCodeAction,
  type CommunityFormState,
} from "./actions";

type T = Dictionary["communities"];

function ErrorLine({ state, t }: { state: CommunityFormState; t: T }) {
  return state?.error ? <p className={ui.error}>{t.errors[state.error]}</p> : null;
}

/** Shown when the member hasn't yet agreed to us processing their LGBTQ community choice. */
type Consent = { consent: string; privacyPolicy: string } | null;

export function RedeemCodeForm({ locale, t, consent }: { locale: string; t: T; consent: Consent }) {
  const [state, action, pending] = useActionState(redeemCodeAction.bind(null, locale), undefined);
  return (
    <form action={action} className="space-y-2" data-testid="redeem-code">
      <label className={ui.label}>
        {t.codeTitle}
        <span className="mt-1 flex flex-wrap gap-2">
          <input
            name="code"
            required
            autoComplete="off"
            translate="no"
            placeholder="XXXXX-XXXXX"
            aria-label={t.codeLabel}
            defaultValue={state?.values?.code ?? ""}
            className={`${ui.input} max-w-56 uppercase tracking-widest`}
          />
          <button className={ui.buttonGhost} disabled={pending}>
            {t.useCode}
          </button>
        </span>
      </label>
      {consent && (
        <ConsentField
          locale={locale}
          text={consent.consent}
          policyLabel={consent.privacyPolicy}
          defaultChecked={state?.values?.sensitiveConsent === "on"}
        />
      )}
      <ErrorLine state={state} t={t} />
    </form>
  );
}

export function ApplyForm(props: {
  locale: string;
  communityId: string;
  t: T;
  hint: string;
  /** The orientation community they'd leave, when this is a switch. */
  leaving: { id: string; name: string } | null;
  consent: Consent;
}) {
  const { t } = props;
  const [state, action, pending] = useActionState(
    applyCommunityAction.bind(null, props.locale, props.communityId),
    undefined,
  );
  if (state?.done) return <p className={ui.success}>{t.applied}</p>;
  return (
    <form action={action} className="space-y-3" data-testid="community-apply">
      <h2 className={ui.h2}>{props.leaving ? t.switchTitle : t.applyTitle}</h2>
      <label className={ui.label}>
        {t.applyLabel}
        <textarea
          name="answer"
          required
          minLength={10}
          maxLength={1000}
          rows={3}
          defaultValue={state?.values?.answer ?? ""}
          className={`${ui.input} mt-1`}
        />
        <span className="mt-1 block text-xs font-normal text-muted">{props.hint}</span>
      </label>
      {props.consent && (
        <ConsentField
          locale={props.locale}
          text={props.consent.consent}
          policyLabel={props.consent.privacyPolicy}
          defaultChecked={state?.values?.sensitiveConsent === "on"}
          required
        />
      )}
      {props.leaving && (
        <label
          className="flex items-start gap-2 rounded-xl border border-warn/40 bg-warn-soft p-3 text-sm"
          data-testid="confirm-leave"
        >
          <input type="checkbox" name="confirmLeave" value={props.leaving.id} required className="mt-1" />
          <span>{t.confirmLeave.replace("{name}", props.leaving.name)}</span>
        </label>
      )}
      <ErrorLine state={state} t={t} />
      <button className={ui.button} disabled={pending}>
        {props.leaving ? t.switchSubmit.replace("{name}", props.leaving.name) : t.applySubmit}
      </button>
    </form>
  );
}

export function CommunityInviteForm({ locale, communityId, t }: { locale: string; communityId: string; t: T }) {
  const [state, action, pending] = useActionState(
    createCommunityInviteAction.bind(null, locale, communityId),
    undefined,
  );
  return (
    <form action={action} className="space-y-2">
      {state?.code ? (
        <p className="font-mono text-sm" data-testid="community-invite-code">
          {formatRich(t.inviteCreated, { code: <NoTranslate>{state.code}</NoTranslate> })}
        </p>
      ) : (
        <button className={ui.buttonGhost} disabled={pending}>
          {t.inviteCreate}
        </button>
      )}
      <ErrorLine state={state} t={t} />
    </form>
  );
}

export function ProposeForm({ locale, t }: { locale: string; t: T }) {
  const [state, action, pending] = useActionState(proposeCommunityAction.bind(null, locale), undefined);
  if (state?.done) return <p className={ui.success}>{t.proposeSent}</p>;
  const v = state?.values;
  return (
    <form action={action} className="space-y-3" data-testid="propose-form">
      <label className={ui.label}>
        {t.proposeName}
        <input
          name="name"
          required
          minLength={2}
          maxLength={40}
          defaultValue={v?.name ?? ""}
          className={`${ui.input} mt-1`}
        />
      </label>
      <label className={ui.label}>
        {t.proposeDescription}
        <input
          name="description"
          required
          minLength={4}
          maxLength={200}
          defaultValue={v?.description ?? ""}
          className={`${ui.input} mt-1`}
        />
      </label>
      <label className={ui.label}>
        {t.proposeReason}
        <textarea
          name="reason"
          required
          minLength={10}
          maxLength={1000}
          rows={3}
          defaultValue={v?.reason ?? ""}
          className={`${ui.input} mt-1`}
        />
        <span className="mt-1 block text-xs font-normal text-muted">{t.proposeReasonHint}</span>
      </label>
      {state?.error && <p className={ui.error}>{t.proposeErrors[state.error]}</p>}
      <button className={ui.button} disabled={pending}>
        {t.proposeSubmit}
      </button>
    </form>
  );
}
