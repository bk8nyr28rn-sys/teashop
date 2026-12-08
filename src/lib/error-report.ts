/**
 * Server error reporting that never leaks who was involved: one JSON line per
 * error in the server log (route pattern, not the URL; no headers, IPs or
 * request bodies; emails and SQL values masked), plus an optional throttled
 * alert to ALERT_WEBHOOK_URL saying only that something broke and where.
 */
export type ErrorContext = { routePath?: string; routeType?: string; method?: string };

const EMAIL = /[^\s@"'<>()]+@[^\s@"'<>()]+\.[^\s@"'<>()]+/g;
/** Postgres echoes values: Key (handle)=(someone) / Failing row contains (...). */
const SQL_VALUES = /(=|contains )\((?:[^()]|\([^()]*\))*\)/g;

export function redact(message: string): string {
  return message.replace(EMAIL, "[email]").replace(SQL_VALUES, "$1(…)").slice(0, 300);
}

export function errorLogLine(err: unknown, ctx: ErrorContext, now = new Date()) {
  const e = err as { name?: unknown; message?: unknown; digest?: unknown } | null;
  return {
    level: "error",
    at: now.toISOString(),
    route: ctx.routePath ?? null,
    type: ctx.routeType ?? null,
    method: ctx.method ?? null,
    name: typeof e?.name === "string" ? e.name : "Error",
    message: redact(typeof e?.message === "string" ? e.message : String(err)),
    digest: typeof e?.digest === "string" ? e.digest : null,
  };
}

const ALERT_EVERY_MS = 10 * 60_000;
let lastAlert = 0;

/** At most one alert per 10 minutes per server; plain-text body (works with ntfy and most webhook inboxes). */
export async function sendAlert(line: ReturnType<typeof errorLogLine>, url = process.env.ALERT_WEBHOOK_URL) {
  if (!url) return false;
  const now = Date.now();
  if (now - lastAlert < ALERT_EVERY_MS) return false;
  lastAlert = now;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain; charset=utf-8" },
      body: `Server error on ${line.route ?? "?"} (${line.name}${line.digest ? ` ${line.digest}` : ""}). Details are in the server log.`,
      signal: AbortSignal.timeout(3000),
    });
    return true;
  } catch {
    return false;
  }
}

/** For tests. */
export function resetAlertThrottle() {
  lastAlert = 0;
}
