"use client";

import { useEffect } from "react";

/**
 * Hides the page at once and replaces it with an ordinary site. `replace`
 * means the Back button doesn't return here (earlier pages stay in history —
 * browsers don't let a site erase that).
 */
function leaveNow(url: string) {
  document.documentElement.style.visibility = "hidden";
  document.title = "";
  window.location.replace(url);
}

/** "Exit" in the header, and Esc pressed twice anywhere. */
export function QuickExit({ url, label, title }: { url: string; label: string; title: string }) {
  useEffect(() => {
    let last = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const now = Date.now();
      if (now - last < 800) leaveNow(url);
      last = now;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [url]);

  return (
    <button
      type="button"
      onClick={() => leaveNow(url)}
      title={title}
      aria-label={title}
      className="inline-flex min-h-9 items-center gap-1 rounded-full border border-line px-3 text-sm text-muted hover:text-ink pointer-coarse:min-h-10"
      data-testid="quick-exit"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden className="size-4">
        <path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {label}
    </button>
  );
}
