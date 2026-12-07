/** Working title — rename the product here once it has a final name. */
export const siteConfig = {
  name: "Qijian",
  minimumAge: 18,
  /** Where people can reach you about their data (shown in the privacy policy). Set before launch. */
  privacyContact: process.env.NEXT_PUBLIC_PRIVACY_CONTACT ?? "privacy@example.org",
  /** Date the privacy policy text last changed. */
  privacyUpdated: "2026-12-07",
} as const;
