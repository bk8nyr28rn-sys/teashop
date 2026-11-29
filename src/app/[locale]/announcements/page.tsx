import { Suspense } from "react";
import { getDb } from "@/db";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { requireArea } from "@/lib/dal";
import { listBoard } from "@/lib/announcements";
import { AnnouncementBoard } from "@/components/announcement-board";
import { ui } from "@/components/ui";

export default async function AnnouncementsPage() {
  const dict = await getDictionary();
  return (
    <div className="space-y-6">
      <h1 className={ui.h1}>{dict.announcements.title}</h1>
      <Suspense fallback={<p className={ui.muted}>{dict.common.loading}</p>}>
        <Board />
      </Suspense>
    </div>
  );
}

async function Board() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  const { userId } = await requireArea(locale, "member");
  const items = await listBoard(getDb(), userId);
  if (items.length === 0) return <p className={ui.panel}>{dict.announcements.empty}</p>;
  return <AnnouncementBoard items={items} locale={locale} dict={dict} />;
}
