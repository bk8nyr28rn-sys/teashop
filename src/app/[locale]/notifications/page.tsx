import { Suspense } from "react";
import { getDb } from "@/db";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { requireArea } from "@/lib/dal";
import { listNotifications } from "@/lib/notifications";
import { Icon } from "@/components/icons";
import { ui } from "@/components/ui";
import { markAllReadAction, openNotificationAction } from "./actions";

export default async function NotificationsPage() {
  const dict = await getDictionary();
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className={ui.h1}>{dict.notifications.title}</h1>
        <p className={ui.muted}>{dict.notifications.intro}</p>
      </header>
      <Suspense fallback={<p className={ui.muted}>{dict.common.loading}</p>}>
        <List />
      </Suspense>
    </div>
  );
}

async function List() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  const { userId } = await requireArea(locale, "member");
  const t = dict.notifications;
  const items = await listNotifications(getDb(), userId);
  if (items.length === 0) return <p className={ui.panel}>{t.empty}</p>;
  const dt = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const anyUnread = items.some((n) => !n.readAt);
  return (
    <div className="space-y-3">
      {anyUnread && (
        <form action={markAllReadAction.bind(null, locale)} className="flex justify-end">
          <button className="text-sm text-muted hover:text-ink pointer-coarse:min-h-10 pointer-coarse:px-2">
            {t.markAll}
          </button>
        </form>
      )}
      <ul className="space-y-2" data-testid="notification-list">
        {items.map((n) => {
          const key = `${n.kind}.${n.outcome}` as keyof typeof t.text;
          return (
            <li key={n.id}>
              <form action={openNotificationAction.bind(null, locale, n.id)}>
                <button
                  className={`${ui.card} flex w-full items-start gap-3 text-left hover:border-accent/40`}
                  data-testid="notification"
                  data-unread={n.readAt ? undefined : "1"}
                >
                  <span className={`mt-0.5 ${n.readAt ? "text-muted" : "text-accent"}`}>
                    <Icon name="bell" className="size-5" />
                  </span>
                  <span className="flex-1 space-y-1">
                    <span className={`block text-sm ${n.readAt ? "" : "font-semibold"}`}>
                      {t.text[key] ?? t.fallback}
                    </span>
                    <span className="block text-xs text-muted">{dt.format(n.createdAt)}</span>
                  </span>
                  {!n.readAt && <span className={ui.badgeAccent}>{t.unread}</span>}
                </button>
              </form>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
