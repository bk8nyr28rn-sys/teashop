import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/db";
import { getPaymentProvider } from "@/lib/payments";
import { expireOverdue } from "@/lib/qa";
import { purgeOldNotifications } from "@/lib/notifications";

/**
 * Daily housekeeping: releases card holds on unanswered questions past their
 * deadline and deletes old notifications.
 * Vercel Cron calls this with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (!secret || given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
    return new Response("Unauthorized", { status: 401 });
  }
  await purgeOldNotifications(getDb());
  const provider = getPaymentProvider();
  if (!provider) return Response.json({ expired: 0, skipped: "payments not configured" });
  const expired = await expireOverdue(getDb(), provider);
  return Response.json({ expired });
}
