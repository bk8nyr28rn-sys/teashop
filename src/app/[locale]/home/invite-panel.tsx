"use client";

import { useActionState } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import { ui } from "@/components/ui";
import { createInviteAction } from "./actions";
import { formatRich, NoTranslate } from "@/components/handle";

/** Invite codes belong to one community: pick which of yours the code opens. */
export function InvitePanel(props: {
  locale: string;
  t: Dictionary["home"];
  communities: { id: string; name: string }[];
}) {
  const { t } = props;
  const [state, action, pending] = useActionState(createInviteAction.bind(null, props.locale), undefined);
  if (props.communities.length === 0) return <p className={ui.muted}>{t.inviteNeedsCommunity}</p>;
  return (
    <form action={action} className="space-y-2">
      <label className={`${ui.label} flex flex-wrap items-center gap-2`}>
        {t.inviteCommunity}
        <select name="communityId" className={`${ui.input} w-auto`} defaultValue={props.communities[0].id}>
          {props.communities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <button className={ui.buttonGhost} disabled={pending}>
        {t.inviteCreate}
      </button>
      {state?.code && (
        <p className="font-mono text-sm" data-testid="invite-code">
          {formatRich(t.inviteCreated, { code: <NoTranslate>{state.code}</NoTranslate> })}
        </p>
      )}
      {state?.error && <p className={ui.error}>{t.inviteLocked}</p>}
    </form>
  );
}
