import "server-only";
import { cookies } from "next/headers";
import { APPEARANCE_COOKIE, hasFlag, parseAppearance, type Appearance } from "./appearance";

/** Reads the device's appearance cookie, so it must run inside a <Suspense> boundary. */
export async function getAppearance(): Promise<Appearance> {
  return parseAppearance((await cookies()).get(APPEARANCE_COOKIE)?.value);
}

/** The flag to show for this community, or null (no flag, or neutral appearance). */
export async function flagFor(slug: string | null | undefined): Promise<string | null> {
  if (!hasFlag(slug)) return null;
  return (await getAppearance()) === "flags" ? slug : null;
}
