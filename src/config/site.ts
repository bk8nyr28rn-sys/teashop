/** Shown until NEXT_PUBLIC_PRIVACY_CONTACT is set; never acceptable in production. */
export const PLACEHOLDER_CONTACT = "privacy@example.org";

/** Working title — rename the product here once it has a final name. */
export const siteConfig = {
  name: "Qijian",
  minimumAge: 18,
  /**
   * Where people can reach you about their data, the terms and moderation decisions.
   * Built into the pages at `next build`; production refuses to start with the placeholder.
   */
  privacyContact: process.env.NEXT_PUBLIC_PRIVACY_CONTACT ?? PLACEHOLDER_CONTACT,
  /**
   * Where "quick exit" goes: an ordinary weather site, so nothing on screen
   * hints at this one. Per UI language.
   */
  quickExitUrl: { zh: "https://www.weather.com.cn/", en: "https://weather.com/" } as Record<string, string>,
  /** Date the privacy policy text last changed. */
  privacyUpdated: "2026-12-08",
  /** Date the terms of service and community guidelines last changed. */
  termsUpdated: "2026-12-08",
} as const;
