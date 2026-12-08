import { afterEach, describe, expect, it, vi } from "vitest";
import { errorLogLine, redact, resetAlertThrottle, sendAlert } from "@/lib/error-report";

describe("error reports never carry personal data", () => {
  afterEach(() => {
    resetAlertThrottle();
    vi.unstubAllGlobals();
  });

  it("masks emails and the values Postgres echoes back", () => {
    expect(redact("no user for someone@mail.example while signing in")).toBe("no user for [email] while signing in");
    expect(
      redact(
        'duplicate key value violates unique constraint "profile_handle_unique" Key (handle)=(moon_tea) already exists',
      ),
    ).toBe('duplicate key value violates unique constraint "profile_handle_unique" Key (handle)=(…) already exists');
    expect(redact('null value in column "x" Failing row contains (abc, someone, 2026-12-08).')).toBe(
      'null value in column "x" Failing row contains (…).',
    );
    expect(redact("x".repeat(1000))).toHaveLength(300);
  });

  it("logs the route pattern, never the URL or headers", () => {
    const err = Object.assign(new Error("boom for a@b.co"), { digest: "123" });
    const line = errorLogLine(err, { routePath: "/[locale]/c/[slug]/p/[postId]", routeType: "render", method: "GET" });
    expect(line).toMatchObject({ route: "/[locale]/c/[slug]/p/[postId]", message: "boom for [email]", digest: "123" });
    expect(JSON.stringify(line)).not.toMatch(/a@b\.co|cookie|x-forwarded-for/i);
  });

  it("sends at most one short alert per 10 minutes", async () => {
    const fetchMock = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    const line = errorLogLine(new Error("secret text"), { routePath: "/api/x" });
    expect(await sendAlert(line, "https://alerts.example/hook")).toBe(true);
    expect(await sendAlert(line, "https://alerts.example/hook")).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body);
    expect(body).toContain("/api/x");
    expect(body).not.toContain("secret text");
    expect(await sendAlert(line, undefined)).toBe(false);
  });
});
