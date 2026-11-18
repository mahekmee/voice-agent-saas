import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDatabase, type TestDatabase } from "../db-test-helper";
import {
  agents,
  appointments,
  calls,
  callTranscripts,
  customers,
  organizationMembers,
  organizations,
  phoneNumbers,
  toolExecutions,
  users,
} from "@/db/schema";
import { getCallStory, getTodayOverview, listCallRows } from "@/server/services/overview.service";
import { resolveCallback } from "@/server/services/call.service";
import { executeTool } from "@/server/tools/executor";
import { ensureToolsRegistered } from "@/server/tools/definitions";
import { NotAMemberError, NotFoundError } from "@/server/errors";

let db: TestDatabase;

// Wednesday Nov 18 2026, 2:00 PM in Austin (CST, UTC-6).
const NOW = new Date("2026-11-18T20:00:00.000Z");

async function seedBusiness(name = "Rivera Plumbing") {
  const [org] = await db
    .insert(organizations)
    .values({
      name,
      slug: `${name.toLowerCase().replace(/\W+/g, "-")}-${crypto.randomUUID()}`,
      timezone: "America/Chicago",
      businessHoursStartMinutes: 480,
      businessHoursEndMinutes: 1080,
      businessDays: [1, 2, 3, 4, 5, 6],
    })
    .returning();
  const [user] = await db
    .insert(users)
    .values({ email: `${crypto.randomUUID()}@example.com`, name: "Carlos", passwordHash: "x" })
    .returning();
  await db.insert(organizationMembers).values({ organizationId: org.id, userId: user.id, role: "owner" });
  const [agent] = await db
    .insert(agents)
    .values({ organizationId: org.id, name: "Front Desk", vapiAssistantId: "asst-1", transferNumber: "+15125550188" })
    .returning();
  const [number] = await db
    .insert(phoneNumbers)
    .values({
      organizationId: org.id,
      agentId: agent.id,
      twilioNumberSid: `PN${crypto.randomUUID().replace(/-/g, "").slice(0, 30)}`,
      e164Number: `+1512555${Math.floor(1000 + Math.random() * 8999)}`,
    })
    .returning();

  async function addCall(values: Partial<typeof calls.$inferInsert> & { startedAt: Date; fromNumber: string }) {
    const [call] = await db
      .insert(calls)
      .values({
        organizationId: org.id,
        agentId: agent.id,
        phoneNumberId: number.id,
        toNumber: number.e164Number,
        status: "completed",
        durationSeconds: 120,
        ...values,
      })
      .returning();
    return call;
  }

  return { org, user, agent, number, addCall };
}

beforeEach(async () => {
  db = await createTestDatabase();
  ensureToolsRegistered();
});

describe("Today overview", () => {
  it("summarises today's calls in the business's own time zone", async () => {
    const { org, user, agent, addCall } = await seedBusiness();
    const [maria] = await db
      .insert(customers)
      .values({ organizationId: org.id, name: "Maria Lopez", phone: "+15125550117", createdAt: new Date("2026-11-18T18:16:40Z") })
      .returning();

    // 12:16 PM Austin: in hours, booked, with an AI summary.
    const booked = await addCall({ fromNumber: "+15125550117", startedAt: new Date("2026-11-18T18:16:00Z"), outcome: "appointment_booked" });
    await db.insert(appointments).values({
      organizationId: org.id, customerId: maria.id, agentId: agent.id, callId: booked.id,
      scheduledAt: new Date("2026-11-19T14:00:00Z"), durationMinutes: 60, createdAt: new Date("2026-11-18T18:17:00Z"),
    });
    await db.insert(callTranscripts).values({
      callId: booked.id, role: "system", content: "Blocked kitchen sink; booked Thursday 8 AM.",
      sequenceNumber: 1, metadata: { source: "end-of-call-report.summary" },
    });
    // 1:30 AM Austin today: outside hours, answered, unknown caller.
    await addCall({ fromNumber: "+17375550181", startedAt: new Date("2026-11-18T07:30:00Z") });
    // Yesterday 11 PM Austin: not today, but in this week's chart (outside hours).
    await addCall({ fromNumber: "+15125550101", startedAt: new Date("2026-11-18T05:00:00Z") });
    // A call that did not connect today.
    await addCall({ fromNumber: "+15125550102", startedAt: new Date("2026-11-18T16:00:00Z"), status: "failed" });

    const overview = await getTodayOverview(db, { organizationId: org.id, userId: user.id, now: NOW });

    expect(overview.stats).toEqual({ answered: 2, answeredOutOfHours: 1, booked: 1, needsYou: 0 });
    expect(overview.calls.map((row) => row.kind)).toEqual(["booked", "missed", "answered"]);
    const first = overview.calls[0];
    expect(first.callerName).toBe("Maria Lopez");
    expect(first.isNewCaller).toBe(true);
    expect(first.headline).toBe("Blocked kitchen sink; booked Thursday 8 AM.");
    expect(first.outOfHours).toBe(false);
    expect(overview.calls[2]).toMatchObject({ callerName: null, outOfHours: true, headline: "Answered." });
    expect(overview.upcoming).toEqual([
      expect.objectContaining({ customerName: "Maria Lopez", scheduledAt: new Date("2026-11-19T14:00:00Z") }),
    ]);
    expect(overview.week.at(-1)).toEqual({ date: "2026-11-18", total: 3, outOfHours: 1 });
    expect(overview.week.at(-2)).toEqual({ date: "2026-11-17", total: 1, outOfHours: 1 });
    expect(overview.weekOutOfHours).toBe(2);
    expect(overview.agent).toMatchObject({ name: "Front Desk", live: true, transferNumber: "+15125550188" });
  });

  it("puts callback requests on Needs you until they are marked done", async () => {
    const { org, user, agent, addCall } = await seedBusiness();
    const call = await addCall({ fromNumber: "+15125550163", startedAt: new Date("2026-11-18T17:42:00Z") });

    const result = await executeTool(db, {
      toolName: "request_callback",
      rawInput: { reason: "Wants a quote for a water heater install, before 5 PM" },
      context: { organizationId: org.id, agentId: agent.id, callId: call.id },
    });
    expect(result.success).toBe(true);

    let overview = await getTodayOverview(db, { organizationId: org.id, userId: user.id, now: NOW });
    expect(overview.stats.needsYou).toBe(1);
    expect(overview.needsYou[0]).toMatchObject({
      kind: "callback",
      callbackOpen: true,
      headline: "Wants a quote for a water heater install, before 5 PM",
    });
    const [stored] = await db.select().from(calls).where(eq(calls.id, call.id));
    expect(stored.outcome).toBe("callback_requested");

    await resolveCallback(db, { organizationId: org.id, userId: user.id, callId: call.id });
    overview = await getTodayOverview(db, { organizationId: org.id, userId: user.id, now: NOW });
    expect(overview.stats.needsYou).toBe(0);
    expect(overview.needsYou).toEqual([]);
  });

  it("never shows or resolves another business's calls", async () => {
    const a = await seedBusiness("Alpha Plumbing");
    const b = await seedBusiness("Beta Electric");
    const bCall = await b.addCall({ fromNumber: "+15125550111", startedAt: new Date("2026-11-18T18:00:00Z") });

    const overview = await getTodayOverview(db, { organizationId: a.org.id, userId: a.user.id, now: NOW });
    expect(overview.calls).toEqual([]);
    const list = await listCallRows(db, { organizationId: a.org.id, userId: a.user.id });
    expect(list.rows).toEqual([]);

    await expect(
      resolveCallback(db, { organizationId: a.org.id, userId: a.user.id, callId: bCall.id }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      getTodayOverview(db, { organizationId: b.org.id, userId: a.user.id, now: NOW }),
    ).rejects.toBeInstanceOf(NotAMemberError);
  });
});

describe("Call story", () => {
  it("weaves the agent's actions into the conversation in time order", async () => {
    const { org, user, agent, addCall } = await seedBusiness();
    const call = await addCall({ fromNumber: "+15125550117", startedAt: new Date("2026-11-18T18:16:00Z") });
    const t = (seconds: number) => new Date(new Date("2026-11-18T18:16:00Z").getTime() + seconds * 1000);
    await db.insert(callTranscripts).values([
      { callId: call.id, role: "assistant", content: "Thanks for calling.", sequenceNumber: 1, timestamp: t(1) },
      { callId: call.id, role: "user", content: "Can you come tomorrow?", sequenceNumber: 2, timestamp: t(5) },
      { callId: call.id, role: "assistant", content: "You're booked.", sequenceNumber: 3, timestamp: t(20) },
      { callId: call.id, role: "system", content: "Booked a visit.", sequenceNumber: 4, timestamp: t(30), metadata: { source: "end-of-call-report.summary" } },
    ]);
    await db.insert(toolExecutions).values([
      { organizationId: org.id, agentId: agent.id, callId: call.id, toolName: "book_appointment", input: {}, output: { booked: false, reason: "outside_business_hours" }, status: "success", durationMs: 5, createdAt: t(10) },
      { organizationId: org.id, agentId: agent.id, callId: call.id, toolName: "book_appointment", input: {}, output: { booked: true, scheduledAt: "2026-11-19T14:00:00.000Z" }, status: "success", durationMs: 5, createdAt: t(15) },
    ]);

    const story = await getCallStory(db, { organizationId: org.id, userId: user.id, callId: call.id });

    expect(story.summary).toBe("Booked a visit.");
    expect(story.timeline.map((item) => (item.type === "line" ? `${item.speaker}: ${item.text}` : `[${item.tone}] ${item.text}`))).toEqual([
      "agent: Thanks for calling.",
      "caller: Can you come tomorrow?",
      "[warn] Declined a time outside your business hours",
      "[good] Booked Thu 8:00 AM in your calendar",
      "agent: You're booked.",
    ]);
  });
});
