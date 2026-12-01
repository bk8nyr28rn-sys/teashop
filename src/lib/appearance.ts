/**
 * Appearance: "flags" (default) shows each LGBTQ community's flag and colours;
 * "neutral" hides them, for opening the app in public. It's a per-device
 * choice (a cookie), not an account setting: the same person may want flags at
 * home and nothing on a work laptop.
 */
export const APPEARANCE_COOKIE = "appearance";
export type Appearance = "flags" | "neutral";

/** Communities that have a flag (the five LGBTQ ones, by slug). */
export const FLAG_SLUGS = ["lesbian", "gay", "bi", "trans", "queer"] as const;
export const hasFlag = (slug: string | null | undefined): slug is (typeof FLAG_SLUGS)[number] =>
  !!slug && (FLAG_SLUGS as readonly string[]).includes(slug);

export const parseAppearance = (value: string | undefined | null): Appearance =>
  value === "neutral" ? "neutral" : "flags";
