import { db } from "@/db";
import { isOutboundCampaignsEnabled } from "@/lib/features";
import { bearerMatches } from "@/server/secure-compare";
import { runCampaignTick } from "@/server/services/campaign-dispatch.service";
import { drainEmailOutbox } from "@/server/services/email-outbox.service";
import { pruneRateLimitCounters } from "@/server/services/rate-limit.service";

/**
 * Scheduled housekeeping, called by Vercel Cron (see vercel.json).
 *
 * Vercel Cron sends a GET with `Authorization: Bearer $CRON_SECRET`. When
 * CRON_SECRET is unset the route returns 404, so an unconfigured
 * deployment has no unauthenticated trigger.
 *
 * Each job runs independently: one failing does not stop the others.
 * - deliver pending transactional email (invitation links)
 * - prune rate-limit counters older than a day
 * - run the outbound campaign scheduler, only if campaigns are enabled
 */
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ error: { message: "Not found." } }, { status: 404 });
  }
  if (!bearerMatches(request.headers.get("authorization"), secret)) {
    return Response.json({ error: { message: "Unauthorized." } }, { status: 401 });
  }

  const results: Record<string, unknown> = {};

  async function run(name: string, job: () => Promise<unknown>) {
    try {
      results[name] = await job();
    } catch (error) {
      console.error(`[cron/maintenance] ${name} failed`, error);
      results[name] = { error: "failed" };
    }
  }

  await run("email", () => drainEmailOutbox(db));
  await run("rateLimitPruned", () =>
    pruneRateLimitCounters(db, { olderThan: new Date(Date.now() - 24 * 60 * 60 * 1000) }),
  );
  if (isOutboundCampaignsEnabled()) {
    await run("campaigns", () => runCampaignTick(db));
  }

  return Response.json({ data: results }, { headers: { "Cache-Control": "no-store" } });
}
