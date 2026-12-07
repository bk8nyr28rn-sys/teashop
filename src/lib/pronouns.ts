/**
 * Pronouns: optional, off by default, shown next to a nickname only to members.
 * Stored as a preset key ("she", "he", "they") or the member's own short text.
 */
export const PRONOUN_PRESETS = ["she", "he", "they"] as const;
export type PronounPreset = (typeof PRONOUN_PRESETS)[number];
export const PRONOUNS_MAX = 20;

const isPreset = (value: string): value is PronounPreset => (PRONOUN_PRESETS as readonly string[]).includes(value);

/**
 * Validates what the member typed or picked. "" clears them; returns undefined
 * when invalid. Custom text: letters, spaces and / - ' . only (no links, no markup).
 */
export function normalizePronouns(input: string): string | null | undefined {
  const value = input.trim().replace(/\s+/g, " ");
  if (!value) return null;
  if (isPreset(value)) return value;
  if (value.length > PRONOUNS_MAX) return undefined;
  return /^[\p{L}\p{M} /'.-]+$/u.test(value) ? value : undefined;
}

/** What to show: presets in the reader's language, custom text as written. */
export function pronounLabel(value: string | null | undefined, labels: Record<PronounPreset, string>): string | null {
  if (!value) return null;
  return isPreset(value) ? labels[value] : value;
}
