import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/db";
import { getPaymentProvider } from "@/lib/payments";
import { expireOverdue } from "@/lib/qa";
import { runRetention } from "@/lib/retention";

/**
 * Daily housekeeping: releases card holds on unanswered questions past their
 * deadline and deletes data we no longer need (see lib/retention.ts).
 * Vercel Cron calls this with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (!secret || given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
    return new Response("Unauthorized", { status: 401 });
  }
  const retention = await runRetention(getDb());
  const provider = getPaymentProvider();
  if (!provider) return Response.json({ expired: 0, retention, skipped: "payments not configured" });
  const expired = await expireOverdue(getDb(), provider);
  return Response.json({ expired, retention });
}
