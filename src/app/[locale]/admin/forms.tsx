"use client";

import { useActionState, useRef } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { QaSettings } from "@/db/schema";
import { ui } from "@/components/ui";
import {
  approveProposalAction,
  createInterestCommunityAction,
  refundAction,
  saveAnnouncementAction,
  saveQaSettingsAction,
  setCommunityModeratorAction,
  updateCommunityTextAction,
} from "./actions";

type C = Dictionary["console"];

/** Refund any amount up to what's left; quick buttons fill common shares. */
export function RefundForm(props: {
  locale: string;
  questionId: string;
  remainingCents: number;
  hint: string;
  t: C;
  errors: Record<string, string>;
}) {
  const { t } = props;
  const [state, action, pending] = useActionState(refundAction.bind(null, props.locale, props.questionId), undefined);
  const amount = useRef<HTMLInputElement>(null);
  const max = props.remainingCents / 100;
  const quick = [
    { label: "25%", value: max * 0.25 },
    { label: "50%", value: max * 0.5 },
    { label: t.reviews.full, value: max },
  ];
  return (
    <form action={action} className="space-y-3" data-testid="refund-form">
      <div className="space-y-1.5">
        <span className={ui.label}>{t.reviews.quick}</span>
        <div className="flex flex-wrap gap-2">
          {quick.map((q) => (
            <button
              key={q.label}
              type="button"
              className={ui.buttonSmall + " border border-line"}
              onClick={() => {
                if (amount.current) amount.current.value = q.value.toFixed(2);
              }}
            >
              {q.label}
            </button>
          ))}
        </div>
      </div>
      <label className={ui.label}>
        {t.reviews.refundLabel}
        <input
          ref={amount}
          name="amount"
          type="number"
          inputMode="decimal"
          min="0.01"
          max={max}
          step="0.01"
          required
          // No default: the admin must choose an amount on purpose.
          defaultValue={state?.amount ?? ""}
          // "0.00", not the maximum: a placeholder showing the full price reads as pre-filled.
          placeholder="0.00"
          className={`${ui.input} mt-1 max-w-40 tabular-nums`}
        />
        <span className="mt-1 block text-xs font-normal text-muted">{props.hint}</span>
      </label>
      <label className={ui.label}>
        {t.reviews.note}
        <input
          name="note"
          maxLength={500}
          defaultValue={state?.note}
          className={`${ui.input} mt-1`}
          autoComplete="off"
        />
      </label>
      {state?.error && <p className={ui.error}>{props.errors[state.error] ?? props.errors["invalid-input"]}</p>}
      <button className={ui.buttonDanger} disabled={pending}>
        {t.reviews.refund}
      </button>
    </form>
  );
}

export function SettingsForm({ locale, t, initial }: { locale: string; t: C; initial: QaSettings }) {
  const [state, action, pending] = useActionState(saveQaSettingsAction.bind(null, locale), undefined);
  const s = t.settings;
  const field = (name: string, label: string, value: number, attrs: { min: number; max: number; step?: number }) => (
    <label className={ui.label}>
      {label}
      <input
        name={name}
        type="number"
        inputMode="decimal"
        required
        defaultValue={state?.values?.[name] ?? value}
        min={attrs.min}
        max={attrs.max}
        step={attrs.step ?? 1}
        className={`${ui.input} mt-1 max-w-40 tabular-nums`}
      />
    </label>
  );
  return (
    <form action={action} className="space-y-4" data-testid="settings-form">
      <div className="grid gap-4 sm:grid-cols-2">
        {field("feePercent", s.fee, initial.feePercent, { min: 0, max: 50 })}
        {field("answerHours", s.hours, initial.answerHours, { min: 12, max: 168 })}
        {field("priceMin", s.priceMin, initial.priceMinCents / 100, { min: 1, max: 1000, step: 0.01 })}
        {field("priceMax", s.priceMax, initial.priceMaxCents / 100, { min: 1, max: 1000, step: 0.01 })}
        {field("maxOpenPerAsker", s.maxOpen, initial.maxOpenPerAsker, { min: 1, max: 10 })}
      </div>
      <fieldset className={`${ui.panel} grid gap-4 sm:grid-cols-2`}>
        {field("overdueWarnAt", s.warnAt, initial.overdueWarnAt, { min: 1, max: 20 })}
        {field("overduePauseAt", s.pauseAt, initial.overduePauseAt, { min: 1, max: 20 })}
        <p className="text-xs text-muted sm:col-span-2">{s.pauseHint}</p>
      </fieldset>
      <p className={ui.muted}>{s.note}</p>
      {state?.error && <p className={ui.error}>{s.invalid}</p>}
      {state?.done && <p className={ui.success}>{s.saved}</p>}
      <button className={ui.button} disabled={pending}>
        {s.save}
      </button>
    </form>
  );
}

/** Appoint a community moderator by nickname (they must already be a member). */
export function CommunityModeratorForm(props: {
  locale: string;
  communityId: string;
  t: Dictionary["console"]["community"];
}) {
  const { t } = props;
  const [state, action, pending] = useActionState(
    setCommunityModeratorAction.bind(null, props.locale, props.communityId, true),
    undefined,
  );
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <label className={`${ui.label} text-xs`}>
        {t.appointLabel}
        <input name="handle" required autoComplete="off" className={`${ui.input} mt-1 w-40`} />
      </label>
      <button className={ui.buttonSmall} disabled={pending}>
        {t.appoint}
      </button>
      {state?.error && <p className={`${ui.error} w-full`}>{t.appointError}</p>}
    </form>
  );
}

type AnnouncementT = Dictionary["console"]["announcements"];
export type AnnouncementDraft = {
  title_zh: string;
  body_zh: string;
  title_en: string;
  body_en: string;
  pinned: boolean;
  endsAt: string | null;
  communityId: string | null;
};

/** Write in one or both languages. The end date is sent as an ISO time in the admin's own time zone. */
export function AnnouncementForm(props: {
  locale: string;
  t: AnnouncementT;
  id: string | null;
  initial?: AnnouncementDraft;
  /** Communities an announcement can be limited to. */
  audiences: { id: string; name: string }[];
}) {
  const { t, initial } = props;
  const [state, action, pending] = useActionState(saveAnnouncementAction.bind(null, props.locale, props.id), undefined);
  const endsIso = useRef<HTMLInputElement>(null);
  const v = state?.values;
  const toLocal = (iso: string | null | undefined) => {
    if (!iso) return "";
    const d = new Date(iso);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  };
  const lang = (code: "zh" | "en", legend: string) => (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">{legend}</legend>
      <label className={ui.label}>
        {t.titleLabel}
        <input
          name={`title_${code}`}
          maxLength={120}
          lang={code}
          defaultValue={v?.[`title_${code}`] ?? initial?.[`title_${code}`] ?? ""}
          className={`${ui.input} mt-1`}
        />
      </label>
      <label className={ui.label}>
        {t.bodyLabel}
        <textarea
          name={`body_${code}`}
          rows={4}
          maxLength={4000}
          lang={code}
          defaultValue={v?.[`body_${code}`] ?? initial?.[`body_${code}`] ?? ""}
          className={`${ui.input} mt-1`}
        />
      </label>
    </fieldset>
  );
  return (
    <form action={action} className="space-y-4" data-testid="announcement-form">
      <div className="grid gap-4 md:grid-cols-2">
        {lang("zh", t.zhLegend)}
        {lang("en", t.enLegend)}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <label className={`${ui.label} text-sm`}>
          {t.audienceLabel}
          <select
            name="communityId"
            defaultValue={v?.communityId ?? initial?.communityId ?? ""}
            className={`${ui.input} mt-1 w-auto`}
          >
            <option value="">{t.audienceAll}</option>
            {props.audiences.map((c) => (
              <option key={c.id} value={c.id}>
                {t.audienceOnly.replace("{name}", c.name)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm font-medium pointer-coarse:min-h-10">
          <input type="checkbox" name="pinned" defaultChecked={v ? v.pinned === "on" : initial?.pinned} />
          {t.pinnedLabel}
        </label>
        <label className={`${ui.label} text-sm`}>
          {t.endsLabel}
          <input
            type="datetime-local"
            name="endsAtLocal"
            defaultValue={v?.endsAtLocal ?? toLocal(initial?.endsAt)}
            onChange={(e) => {
              if (endsIso.current) endsIso.current.value = e.target.value ? new Date(e.target.value).toISOString() : "";
            }}
            className={`${ui.input} mt-1 w-auto`}
          />
        </label>
        <input type="hidden" name="endsAt" ref={endsIso} defaultValue={v?.endsAt ?? initial?.endsAt ?? ""} />
      </div>
      {state?.error && <p className={ui.error}>{t.errors[state.error]}</p>}
      <button className={ui.button} disabled={pending}>
        {props.id ? t.update : t.publish}
      </button>
    </form>
  );
}

type CommunitiesT = Dictionary["console"]["communities"];
export type CommunityTextDraft = { nameZh: string; nameEn: string; descZh: string; descEn: string };

/** Bilingual name + description: approve a proposal, create an interest community, or edit any community. */
export function CommunityTextForm(props: {
  locale: string;
  t: CommunitiesT;
  mode: "approve" | "create" | "edit";
  targetId?: string;
  initial?: CommunityTextDraft;
  submitLabel: string;
}) {
  const { t } = props;
  const bound =
    props.mode === "approve"
      ? approveProposalAction.bind(null, props.locale, props.targetId ?? "")
      : props.mode === "edit"
        ? updateCommunityTextAction.bind(null, props.locale, props.targetId ?? "")
        : createInterestCommunityAction.bind(null, props.locale);
  const [state, action, pending] = useActionState(bound, undefined);
  const v = state?.values ?? props.initial;
  const field = (name: keyof CommunityTextDraft, label: string, lang: "zh" | "en", max: number) => (
    <label className={`${ui.label} text-sm`}>
      {label}
      <input name={name} lang={lang} maxLength={max} defaultValue={v?.[name] ?? ""} className={`${ui.input} mt-1`} />
    </label>
  );
  return (
    <form action={action} className="space-y-3" data-testid={`community-form-${props.mode}`}>
      <div className="grid gap-3 sm:grid-cols-2">
        {field("nameZh", t.nameZh, "zh", 40)}
        {field("nameEn", t.nameEn, "en", 40)}
        {field("descZh", t.descZh, "zh", 200)}
        {field("descEn", t.descEn, "en", 200)}
      </div>
      {state?.error && <p className={ui.error}>{t.errors[state.error]}</p>}
      {state?.done && props.mode !== "approve" && <p className={ui.success}>{t.saved}</p>}
      <button className={ui.button} disabled={pending}>
        {props.submitLabel}
      </button>
    </form>
  );
}
