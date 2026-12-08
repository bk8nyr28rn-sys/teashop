import Link from "next/link";
import { hasLocale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { getDb } from "@/db";
import { getViewer } from "@/lib/dal";
import { unreadCount } from "@/lib/notifications";
import { Icon } from "./icons";
import { canEnterMemberArea } from "@/lib/permissions";
import { LocaleCookieSync, LocaleSwitcher } from "./locale-switcher";
import { Logo } from "./logo";
import { QuickExit } from "./quick-exit";
import { siteConfig } from "@/config/site";
import { BottomNav, TopNav, type NavItem } from "./nav";
import { SignOutButton } from "./sign-out-button";
import { ui } from "./ui";

/** Reads the session, so it must render inside a <Suspense> boundary. */
export async function SiteHeader() {
  const [locale, dict, viewer] = await Promise.all([getLocale(), getDictionary(), getViewer()]);
  const member = canEnterMemberArea(viewer?.profile ?? null);
  const items: NavItem[] = member
    ? [
        { href: `/${locale}/home`, label: dict.nav.home, icon: "home" },
        { href: `/${locale}/circles`, label: dict.nav.circles, icon: "circles" },
        { href: `/${locale}/ask`, label: dict.nav.ask, icon: "ask" },
        { href: `/${locale}/me`, label: dict.nav.me, icon: "me" },
      ]
    : [];
  const needsMfa = viewer?.staffMfa === "setup" || viewer?.staffMfa === "verify";
  const unread = member && viewer ? await unreadCount(getDb(), viewer.userId) : 0;
  const savedLocale = viewer?.profile.locale;

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-line/70 bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4 group-has-[.admin-wide]/body:max-w-5xl xl:group-has-[.admin-wide]/body:max-w-6xl">
          <Link
            href={`/${locale}${member ? "/home" : ""}`}
            aria-label="Home"
            className="inline-flex items-center pointer-coarse:min-h-10"
          >
            <Logo />
          </Link>
          <TopNav items={items} />
          <div className="ml-auto flex items-center gap-2">
            {needsMfa && (
              <Link className={`${ui.badgeDanger} ${ui.touchChip}`} href={`/${locale}/settings/security`}>
                {viewer.staffMfa === "setup" ? dict.nav.mfaSetup : dict.nav.mfaVerify}
              </Link>
            )}
            {member && (
              <Link
                href={`/${locale}/notifications`}
                className="relative inline-flex size-9 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-ink pointer-coarse:size-10"
                aria-label={unread ? `${dict.notifications.title} (${unread})` : dict.notifications.title}
                data-testid="notification-bell"
              >
                <Icon name="bell" className="size-5" />
                {unread > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-accent px-1 text-center text-[10px] leading-4 font-semibold text-white">
                    {unread > 9 ? "9+" : unread}
                  </span>
                )}
              </Link>
            )}
            <QuickExit
              url={siteConfig.quickExitUrl[locale] ?? siteConfig.quickExitUrl.en}
              label={dict.quickExit.label}
              title={dict.quickExit.title}
            />
            <LocaleSwitcher current={locale} label={dict.common.language} signedIn={!!viewer} />
            {hasLocale(savedLocale) && <LocaleCookieSync locale={savedLocale} />}
            {!viewer && (
              <Link className={`${ui.button} min-h-9 px-4 text-sm`} href={`/${locale}/sign-in`}>
                {dict.common.signIn}
              </Link>
            )}
            {viewer && !member && (
              <>
                <Link className={ui.buttonSmall} href={`/${locale}/settings`}>
                  {dict.nav.settings}
                </Link>
                <SignOutButton locale={locale} label={dict.common.signOut} />
              </>
            )}
          </div>
        </div>
      </header>
      {member && <BottomNav items={items} />}
    </>
  );
}
