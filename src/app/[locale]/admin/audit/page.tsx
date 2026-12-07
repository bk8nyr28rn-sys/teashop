import { Suspense } from "react";
import { getDb } from "@/db";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { formatMoney, qaConfig } from "@/config/qa";
import { requireArea } from "@/lib/dal";
import { listAuditLog } from "@/lib/qa-admin";
import { ui } from "@/components/ui";
import { qCode } from "../ui";
import { Handle } from "@/components/handle";

export default async function AdminAuditPage() {
  const dict = await getDictionary();
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className={ui.h1}>{dict.console.audit.title}</h1>
        <p className={ui.muted}>{dict.console.audit.retention}</p>
      </header>
      <Suspense fallback={<p className={ui.muted}>{dict.common.loading}</p>}>
        <Audit />
      </Suspense>
    </div>
  );
}

/** Long opaque ids (user ids, uuids) are shortened like everywhere else in the console. */
const shortId = (v: string) => (/^[A-Za-z0-9-]{20,}$/.test(v) ? `#${qCode(v)}` : v);

type MetaLabels = { keys: Record<string, string>; reasons: Record<string, string>; money: (cents: number) => string };

/** Meta in the admin's language where we know the key; ids shortened; never question or post text. */
function describeMeta(meta: unknown, l: MetaLabels): string {
  if (!meta || typeof meta !== "object") return "";
  const value = (k: string, v: unknown): string => {
    if (k === "refundCents" && typeof v === "number") return l.money(v);
    if (k === "reason" && typeof v === "string" && l.reasons[v]) return l.reasons[v];
    return typeof v === "object" ? JSON.stringify(v) : shortId(String(v));
  };
  return Object.entries(meta as Record<string, unknown>)
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([k, v]) => {
      const key = l.keys[k] ?? k;
      return v && typeof v === "object" && "from" in v && "to" in v
        ? `${key}: ${String((v as { from: unknown }).from)} → ${String((v as { to: unknown }).to)}`
        : `${key}: ${value(k, v)}`;
    })
    .join(" · ");
}

async function Audit() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  const viewer = await requireArea(locale, "admin");
  const rows = await listAuditLog(getDb(), viewer, 200);
  const dt = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });
  const a = dict.console.audit;
  // Unknown codes (a newer server, an old row) fall back to the raw code rather than vanishing.
  const label = (action: string) => (a.actions as Record<string, string>)[action] ?? action;
  const target = (type: string) => (a.targets as Record<string, string>)[type] ?? type;
  const metaLabels: MetaLabels = {
    keys: a.meta,
    reasons: dict.console.reasons,
    money: (c) => formatMoney(c, qaConfig.currency, locale),
  };
  if (rows.length === 0) return <p className={`${ui.panel} text-sm text-muted`}>{dict.console.audit.empty}</p>;
  return (
    <ul
      className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface text-sm"
      data-testid="audit"
    >
      {rows.map((r) => (
        <li key={r.id} className="grid gap-1 px-5 py-3 sm:grid-cols-[9rem_1fr]">
          <span className="text-xs text-muted tabular-nums">{dt.format(r.createdAt)}</span>
          <span className="min-w-0 break-words">
            <span className="font-medium">
              {r.actorHandle ? <Handle>{r.actorHandle}</Handle> : dict.console.audit.system}
            </span>{" "}
            <span data-action={r.action} title={`${a.codeHint}: ${r.action}`}>
              {label(r.action)}
            </span>{" "}
            <span className="text-muted">
              · {target(r.targetType)} #{qCode(r.targetId)}
            </span>
            {r.meta ? <span className="block text-xs text-muted">{describeMeta(r.meta, metaLabels)}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
