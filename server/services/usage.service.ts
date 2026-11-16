import { and, eq, gte, sql } from "drizzle-orm";
import type { Database } from "@/db";
import { calls, organizations } from "@/db/schema";
import { NotFoundError } from "@/server/errors";
import { requireMembership } from "@/server/services/organization.service";
import { requirePlatformOperator } from "@/server/platform";

export interface MonthlyUsage {
  periodStart: Date;
  usedSeconds: number;
  usedMinutes: number;
  limitMinutes: number;
  /** True once usage has reached the limit; new AI calls are refused. */
  limitReached: boolean;
}

/** Start of the current billing month, in UTC. */
export function startOfUsageMonth(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/**
 * Talk time used by a workspace this calendar month (UTC), across inbound
 * and outbound calls, against its operator-set minute limit. Calls still
 * in progress have no duration yet and are not counted until they end.
 *
 * No membership check: this is also called from the Twilio webhook, where
 * the organization was resolved from OUR phone_numbers table.
 */
export async function getMonthlyUsage(
  db: Database,
  params: { organizationId: string; now?: Date },
): Promise<MonthlyUsage> {
  const periodStart = startOfUsageMonth(params.now ?? new Date());

  const [[org], [usage]] = await Promise.all([
    db
      .select({ limit: organizations.monthlyMinuteLimit })
      .from(organizations)
      .where(eq(organizations.id, params.organizationId))
      .limit(1),
    db
      .select({
        seconds: sql<string>`coalesce(sum(${calls.durationSeconds}), 0)`,
      })
      .from(calls)
      .where(
        and(
          eq(calls.organizationId, params.organizationId),
          gte(calls.startedAt, periodStart),
        ),
      ),
  ]);

  if (!org) {
    throw new NotFoundError("Organization");
  }

  const usedSeconds = Number(usage?.seconds ?? 0);
  return {
    periodStart,
    usedSeconds,
    usedMinutes: Math.ceil(usedSeconds / 60),
    limitMinutes: org.limit,
    limitReached: usedSeconds >= org.limit * 60,
  };
}

/** Usage for the settings page — any workspace member may see it. */
export async function getMonthlyUsageForMember(
  db: Database,
  params: { organizationId: string; userId: string; now?: Date },
): Promise<MonthlyUsage> {
  await requireMembership(db, params);
  return getMonthlyUsage(db, params);
}

/** Platform operators only: change a workspace's monthly minute limit. */
export async function setMonthlyMinuteLimit(
  db: Database,
  params: { organizationId: string; userId: string; limitMinutes: number },
): Promise<void> {
  await requireMembership(db, params);
  await requirePlatformOperator(db, params.userId);

  await db
    .update(organizations)
    .set({ monthlyMinuteLimit: params.limitMinutes, updatedAt: new Date() })
    .where(eq(organizations.id, params.organizationId));
}
