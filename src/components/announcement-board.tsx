import Link from "next/link";
import type { Announcement } from "@/db/schema";
import type { Dictionary } from "@/i18n/dictionaries";
import { localized } from "@/lib/announcements";
import { Icon } from "./icons";
import { ui } from "./ui";

/**
 * The announcement board members see. `compact` (Home) clamps long text and
 * links to the full page.
 */
export function AnnouncementBoard(props: {
  items: (Announcement & { isNew: boolean })[];
  locale: string;
  dict: Dictionary;
  compact?: boolean;
}) {
  const t = props.dict.announcements;
  const dt = new Intl.DateTimeFormat(props.locale, { dateStyle: "medium" });
  return (
    <ul className="space-y-3" data-testid="announcement-board">
      {props.items.map((a) => {
        const text = localized(a, props.locale);
        return (
          <li
            key={a.id}
            className={`rounded-3xl border p-5 ${a.pinned ? "border-accent/30 bg-accent-soft/60" : "border-line bg-surface"}`}
            data-testid="announcement"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <Icon name="megaphone" className="size-4 text-accent" />
              {a.pinned && <span className={ui.badgeAccent}>{t.pinned}</span>}
              {a.isNew && <span className={ui.badgeSuccess}>{t.new}</span>}
              <span>{dt.format(a.createdAt)}</span>
            </div>
            <div lang={text.lang} className="mt-2 space-y-1">
              <h3 className="font-semibold break-words">{text.title}</h3>
              <p className={`whitespace-pre-wrap break-words text-sm ${props.compact ? "line-clamp-3" : ""}`}>
                {text.body}
              </p>
            </div>
          </li>
        );
      })}
      {props.compact && (
        <li>
          <Link href={`/${props.locale}/announcements`} className="text-sm text-muted hover:text-ink">
            {t.all} →
          </Link>
        </li>
      )}
    </ul>
  );
}
