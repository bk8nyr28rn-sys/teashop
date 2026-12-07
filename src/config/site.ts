/** Working title — rename the product here once it has a final name. */
export const siteConfig = {
  name: "Qijian",
  minimumAge: 18,
  /** Where people can reach you about their data (shown in the privacy policy). Set before launch. */
  privacyContact: process.env.NEXT_PUBLIC_PRIVACY_CONTACT ?? "privacy@example.org",
  /**
   * Where "quick exit" goes: an ordinary weather site, so nothing on screen
   * hints at this one. Per UI language.
   */
  quickExitUrl: { zh: "https://www.weather.com.cn/", en: "https://weather.com/" } as Record<string, string>,
  /** Date the privacy policy text last changed. */
  privacyUpdated: "2026-12-08",
} as const;
