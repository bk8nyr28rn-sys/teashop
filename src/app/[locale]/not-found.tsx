import Link from "next/link";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { ui } from "@/components/ui";

/** Shown for missing pages and for communities that are closed or hidden from the viewer. */
export default async function NotFound() {
  const [locale, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <div className="space-y-4 py-10 text-center" data-testid="not-found">
      <p className="text-4xl" aria-hidden>
        🧭
      </p>
      <h1 className={ui.h1}>{dict.common.notFoundTitle}</h1>
      <p className={ui.muted}>{dict.common.notFoundBody}</p>
      <Link href={`/${locale}/home`} className={`${ui.buttonGhost} inline-flex`}>
        {dict.common.backHome}
      </Link>
    </div>
  );
}
