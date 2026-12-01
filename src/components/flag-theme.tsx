"use client";

import { useEffect } from "react";
import { APPEARANCE_COOKIE, parseAppearance } from "@/lib/appearance";

export function readAppearanceCookie() {
  const match = document.cookie.match(new RegExp(`(?:^|; )${APPEARANCE_COOKIE}=([^;]*)`));
  return parseAppearance(match?.[1]);
}

/**
 * Tints the whole page with a community's flag while that page is shown.
 * An effect (not markup) because Next keeps visited pages around hidden;
 * effects are cleaned up when a page is hidden, so the colours leave with it.
 */
export function FlagTheme({ slug }: { slug: string }) {
  useEffect(() => {
    if (readAppearanceCookie() === "neutral") return;
    document.body.dataset.flag = slug;
    return () => {
      if (document.body.dataset.flag === slug) delete document.body.dataset.flag;
    };
  }, [slug]);
  return null;
}
