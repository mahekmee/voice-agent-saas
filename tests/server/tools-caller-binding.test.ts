import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

vi.mock("@/server/integrations/twilio/sms", () => ({
  sendSms: vi.fn(async () => ({ messageSid: "SM123", status: "queued" })),
}));

import { createTestDatabase, type TestDatabase } from "../db-test-helper";
import { agents, calls, organizations, phoneNumbers } from "@/db/schema";
import { executeTool } from "@/server/tools/executor";
import { ensureToolsRegistered } from "@/server/tools/definitions";
import { sendSms } from "@/server/integrations/twilio/sms";

let db: TestDatabase;

const BUSINESS = "+14155559000";
const CALLER = "+12125550147";

async function seed(direction: "inbound" | "outbound" = "inbound") {
  const [org] = await db
    .insert(organizations)
    .values({ name: "Rivera Plumbing", slug: `rivera-${crypto.randomUUID()}` })
    .returning();
  const [agent] = await db
    .insert(agents)
    .values({ organizationId: org.id, name: "Front Desk" })
    .returning();
  const [phoneNumber] = await db
    .insert(phoneNumbers)
    .values({
      organizationId: org.id,
      agentId: agent.id,
      twilioNumberSid: `PN${crypto.randomUUID().replace(/-/g, "").slice(0, 30)}`,
      e164Number: BUSINESS,
    })
    .returning();
  const [call] = await db
    .insert(calls)
    .values({
      organizationId: org.id,
      agentId: agent.id,
      phoneNumberId: phoneNumber.id,
      twilioCallSid: `CA${crypto.randomUUID().replace(/-/g, "").slice(0, 30)}`,
      fromNumber: direction === "inbound" ? CALLER : BUSINESS,
      toNumber: direction === "inbound" ? BUSINESS : CALLER,
    })
    .returning();
  return { context: { organizationId: org.id, agentId: agent.id, callId: call.id }, call };
}

beforeEach(async () => {
  db = await createTestDatabase();
  ensureToolsRegistered();
  vi.mocked(sendSms).mockClear();
});

describe("send_sms is bound to the person on the call", () => {
  it("texts the inbound caller from the business number", async () => {
    const { context } = await seed("inbound");
    const result = await executeTool(db, {
      toolName: "send_sms",
      rawInput: { body: "You're booked for Tuesday at 9:00 AM." },
      context,
    });

    expect(result.success).toBe(true);
    expect(sendSms).toHaveBeenCalledWith({
      to: CALLER,
      from: BUSINESS,
      body: "You're booked for Tuesday at 9:00 AM.",
    });
  });

  it("texts the dialled contact on an outbound call", async () => {
    const { context } = await seed("outbound");
    await executeTool(db, { toolName: "send_sms", rawInput: { body: "Hi" }, context });
    expect(sendSms).toHaveBeenCalledWith(expect.objectContaining({ to: CALLER, from: BUSINESS }));
  });

  it("ignores a destination injected into the tool arguments", async () => {
    const { context } = await seed("inbound");
    await executeTool(db, {
      toolName: "send_sms",
      rawInput: { to: "+19005550100", body: "spam" },
      context,
    });
    expect(sendSms).toHaveBeenCalledOnce();
    expect(vi.mocked(sendSms).mock.calls[0][0].to).toBe(CALLER);
  });

  it("refuses to text a withheld caller ID", async () => {
    const { context, call } = await seed("inbound");
    await db.update(calls).set({ fromNumber: "anonymous" }).where(eq(calls.id, call.id));

    const result = await executeTool(db, { toolName: "send_sms", rawInput: { body: "Hi" }, context });
    expect(result.success).toBe(false);
    expect(sendSms).not.toHaveBeenCalled();
  });

  it("still caps texts at three per call", async () => {
    const { context } = await seed("inbound");
    for (let i = 0; i < 3; i += 1) {
      const sent = await executeTool(db, { toolName: "send_sms", rawInput: { body: `msg ${i}` }, context });
      expect(sent.success).toBe(true);
    }
    const fourth = await executeTool(db, { toolName: "send_sms", rawInput: { body: "one more" }, context });
    expect(fourth).toEqual({ success: false, error: "SMS limit reached for this call." });
    expect(sendSms).toHaveBeenCalledTimes(3);
  });
});
