"use client";

import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { APPEARANCE_COOKIE, type Appearance } from "@/lib/appearance";
import { readAppearanceCookie } from "./flag-theme";

type T = { title: string; flags: string; neutral: string; hint: string };

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Saves the choice on this device and applies it at once (flags already on screen disappear). */
function applyAppearance(next: Appearance) {
  document.cookie = `${APPEARANCE_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  document.documentElement.dataset.appearance = next;
  if (next === "neutral") delete document.body.dataset.flag;
  listeners.forEach((listener) => listener());
}

function syncHtml() {
  document.documentElement.dataset.appearance = readAppearanceCookie();
}

/** Mirrors the cookie onto <html> so CSS can hide flags left in cached pages. */
export function AppearanceSync() {
  useEffect(syncHtml, []);
  return null;
}

/** Per-device switch between community flags and a neutral look. Works before sign-in. */
export function AppearanceSwitch({ t, compact }: { t: T; compact?: boolean }) {
  const router = useRouter();
  // null on the server: the buttons render unpressed until the browser reads the cookie.
  const value = useSyncExternalStore(subscribe, readAppearanceCookie, () => null);

  const choose = (next: Appearance) => {
    applyAppearance(next);
    router.refresh();
  };

  return (
    <div className="space-y-2" data-testid="appearance-switch">
      {!compact && <p className="text-sm font-medium">{t.title}</p>}
      <div role="group" aria-label={t.title} className="inline-flex rounded-full border border-line bg-surface p-1">
        {(["flags", "neutral"] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => choose(option)}
            className="rounded-full px-3 py-1.5 text-sm text-muted aria-pressed:bg-accent aria-pressed:text-accent-ink pointer-coarse:min-h-10 pointer-coarse:px-4"
          >
            {option === "flags" ? t.flags : t.neutral}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted">{t.hint}</p>
    </div>
  );
}
