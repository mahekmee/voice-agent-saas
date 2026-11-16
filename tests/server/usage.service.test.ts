import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDatabase, type TestDatabase } from "../db-test-helper";
import { agents, calls, organizationMembers, organizations, phoneNumbers, users } from "@/db/schema";
import {
  getMonthlyUsage,
  setMonthlyMinuteLimit,
  startOfUsageMonth,
} from "@/server/services/usage.service";
import { PlatformOperatorRequiredError } from "@/server/platform";

let db: TestDatabase;

async function seed(limitMinutes = 10) {
  const [org] = await db
    .insert(organizations)
    .values({ name: "Rivera Plumbing", slug: `rivera-${crypto.randomUUID()}`, monthlyMinuteLimit: limitMinutes })
    .returning();
  const [agent] = await db.insert(agents).values({ organizationId: org.id, name: "Front Desk" }).returning();
  const [phoneNumber] = await db
    .insert(phoneNumbers)
    .values({
      organizationId: org.id,
      agentId: agent.id,
      twilioNumberSid: `PN${crypto.randomUUID().replace(/-/g, "").slice(0, 30)}`,
      e164Number: `+1415555${Math.floor(1000 + Math.random() * 8999)}`,
    })
    .returning();
  return { org, agent, phoneNumber };
}

async function addCall(
  ids: { orgId: string; agentId: string; phoneNumberId: string },
  startedAt: Date,
  durationSeconds: number | null,
) {
  await db.insert(calls).values({
    organizationId: ids.orgId,
    agentId: ids.agentId,
    phoneNumberId: ids.phoneNumberId,
    twilioCallSid: `CA${crypto.randomUUID().replace(/-/g, "").slice(0, 30)}`,
    fromNumber: "+12125550147",
    toNumber: "+14155559000",
    status: "completed",
    startedAt,
    durationSeconds,
  });
}

beforeEach(async () => {
  db = await createTestDatabase();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("monthly usage", () => {
  const now = new Date("2026-11-16T15:00:00.000Z");

  it("starts the usage month on the first of the month in UTC", () => {
    expect(startOfUsageMonth(now).toISOString()).toBe("2026-11-01T00:00:00.000Z");
  });

  it("sums this month's talk time and ignores last month and in-progress calls", async () => {
    const { org, agent, phoneNumber } = await seed(10);
    const ids = { orgId: org.id, agentId: agent.id, phoneNumberId: phoneNumber.id };
    await addCall(ids, new Date("2026-11-02T10:00:00.000Z"), 125);
    await addCall(ids, new Date("2026-11-10T10:00:00.000Z"), 60);
    await addCall(ids, new Date("2026-11-15T10:00:00.000Z"), null);
    await addCall(ids, new Date("2026-10-31T23:00:00.000Z"), 3000);

    const usage = await getMonthlyUsage(db, { organizationId: org.id, now });
    expect(usage.usedSeconds).toBe(185);
    expect(usage.usedMinutes).toBe(4);
    expect(usage.limitMinutes).toBe(10);
    expect(usage.limitReached).toBe(false);
  });

  it("reports the limit reached once usage meets it", async () => {
    const { org, agent, phoneNumber } = await seed(2);
    await addCall({ orgId: org.id, agentId: agent.id, phoneNumberId: phoneNumber.id }, new Date("2026-11-03T10:00:00.000Z"), 120);

    const usage = await getMonthlyUsage(db, { organizationId: org.id, now });
    expect(usage.limitReached).toBe(true);
  });

  it("does not count another workspace's calls", async () => {
    const a = await seed(1);
    const b = await seed(1);
    await addCall({ orgId: b.org.id, agentId: b.agent.id, phoneNumberId: b.phoneNumber.id }, new Date("2026-11-03T10:00:00.000Z"), 600);

    const usage = await getMonthlyUsage(db, { organizationId: a.org.id, now });
    expect(usage.usedSeconds).toBe(0);
    expect(usage.limitReached).toBe(false);
  });

  it("lets only a platform operator change the limit", async () => {
    const { org } = await seed(10);
    const [owner] = await db
      .insert(users)
      .values({ email: "owner@rivera.test", name: "Owner", passwordHash: "x" })
      .returning();
    const [operator] = await db
      .insert(users)
      .values({ email: "ops@sageline.test", name: "Ops", passwordHash: "x" })
      .returning();
    await db.insert(organizationMembers).values([
      { organizationId: org.id, userId: owner.id, role: "owner" },
      { organizationId: org.id, userId: operator.id, role: "owner" },
    ]);
    vi.stubEnv("PLATFORM_OPERATOR_EMAILS", "ops@sageline.test");

    await expect(
      setMonthlyMinuteLimit(db, { organizationId: org.id, userId: owner.id, limitMinutes: 99_999 }),
    ).rejects.toBeInstanceOf(PlatformOperatorRequiredError);

    await setMonthlyMinuteLimit(db, { organizationId: org.id, userId: operator.id, limitMinutes: 1000 });
    const usage = await getMonthlyUsage(db, { organizationId: org.id, now });
    expect(usage.limitMinutes).toBe(1000);
  });
});
