import { PLACEHOLDER_CONTACT, siteConfig } from "@/config/site";
import type { Instrumentation } from "next";
import { productionEnvErrors } from "@/lib/env";
import { errorLogLine, sendAlert } from "@/lib/error-report";

export function register() {
  if (process.env.NODE_ENV !== "production") return;
  // `next build` also loads this file; only enforce for a running server.
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const errors = productionEnvErrors(process.env);
  if (siteConfig.privacyContact === PLACEHOLDER_CONTACT) {
    errors.push(
      "NEXT_PUBLIC_PRIVACY_CONTACT: this build was made without it, so pages show a placeholder; set it and rebuild",
    );
  }
  if (errors.length) {
    throw new Error(`Refusing to start: missing or invalid configuration:\n  - ${errors.join("\n  - ")}`);
  }
}

/** Server errors: one redacted log line (no URL, IP, headers or body) and an optional alert. */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const line = errorLogLine(err, {
    routePath: context.routePath,
    routeType: context.routeType,
    method: request.method,
  });
  console.error(JSON.stringify(line));
  if (process.env.NODE_ENV === "production") await sendAlert(line);
};
