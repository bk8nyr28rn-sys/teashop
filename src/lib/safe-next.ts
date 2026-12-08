/**
 * Where a page may send someone back to after a detour (e.g. two-step
 * verification): only this site's own pages, in the same language.
 * Anything else — other sites, protocol-relative URLs, odd characters — is dropped.
 */
export function safeNext(locale: string, next: unknown): string | null {
  if (typeof next !== "string" || next.length > 200) return null;
  if (!next.startsWith(`/${locale}/`) || next.includes("//") || next.includes("\\")) return null;
  return /^\/[a-z]{2}\/[\w\-./?=&%]*$/.test(next) ? next : null;
}
