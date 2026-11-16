import { beforeEach, describe, expect, it, vi } from "vitest";
import { afterEach } from "vitest";
import { eq } from "drizzle-orm";

vi.mock("@/server/integrations/google/calendar", () => ({
  getGoogleCalendarBusyIntervals: vi.fn(async () => []),
  createGoogleCalendarEvent: vi.fn(async () => "google-event-id"),
  deleteGoogleCalendarEvent: vi.fn(async () => undefined),
}));

vi.mock("@/server/integrations/hubspot/client", () => ({
  findHubSpotContactByPhoneIfConnected: vi.fn(async () => null),
  syncHubSpotContactIfConnected: vi.fn(async () => null),
  createHubSpotDealIfConnected: vi.fn(async () => null),
}));

import { createTestDatabase, type TestDatabase } from "../db-test-helper";
import {
  agents,
  appointments,
  calls,
  customers,
  jobs,
  organizations,
  phoneNumbers,
} from "@/db/schema";
import { executeTool } from "@/server/tools/executor";
import { ensureToolsRegistered } from "@/server/tools/definitions";
import type { ToolContext } from "@/server/tools/types";
import {
  createGoogleCalendarEvent,
  getGoogleCalendarBusyIntervals,
} from "@/server/integrations/google/calendar";
import {
  createHubSpotDealIfConnected,
  syncHubSpotContactIfConnected,
} from "@/server/integrations/hubspot/client";

let db: TestDatabase;

async function seedOrgAgentAndCall(namePrefix: string) {
  const [org] = await db
    .insert(organizations)
    .values({
      name: `${namePrefix} Inc`,
      slug: `${namePrefix.toLowerCase()}-${crypto.randomUUID()}`,
      // The original availability assertions were written against UTC
      // business hours; time-zone behaviour has its own tests below.
      timezone: "UTC",
    })
    .returning();
  const [agent] = await db
    .insert(agents)
    .values({ organizationId: org.id, name: `${namePrefix} Agent` })
    .returning();
  const [phoneNumber] = await db
    .insert(phoneNumbers)
    .values({
      organizationId: org.id,
      agentId: agent.id,
      twilioNumberSid: `PN${crypto.randomUUID().replace(/-/g, "").slice(0, 30)}`,
      e164Number: `+1415555${Math.floor(1000 + Math.random() * 8999)}`,
    })
    .returning();
  const [call] = await db
    .insert(calls)
    .values({
      organizationId: org.id,
      agentId: agent.id,
      phoneNumberId: phoneNumber.id,
      twilioCallSid: `CA${crypto.randomUUID().replace(/-/g, "").slice(0, 30)}`,
      fromNumber: "+15005550006",
      toNumber: phoneNumber.e164Number,
    })
    .returning();
  return { org, agent, call };
}

async function seedOrgAndAgent() {
  const { org: orgA, agent: agentA, call: callA } = await seedOrgAgentAndCall("Acme");
  const { org: orgB, agent: agentB, call: callB } = await seedOrgAgentAndCall("Other");
  return { orgA, agentA, callA, orgB, agentB, callB };
}

function ctx(organizationId: string, agentId: string, callId: string): ToolContext {
  return { organizationId, agentId, callId };
}

beforeEach(async () => {
  // Pin "now" before the October 2026 dates used below so that the
  // in-the-past guard does not reject them. Only Date is faked; timers
  // stay real so pglite keeps working.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-01T12:00:00.000Z"));
  db = await createTestDatabase();
  vi.mocked(getGoogleCalendarBusyIntervals).mockReset().mockResolvedValue([]);
  vi.mocked(createGoogleCalendarEvent).mockReset().mockResolvedValue("google-event-id");
  vi.mocked(syncHubSpotContactIfConnected).mockReset().mockResolvedValue(null);
  vi.mocked(createHubSpotDealIfConnected).mockReset().mockResolvedValue(null);
  ensureToolsRegistered();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("get_customer / create_customer", () => {
  // Every seeded call comes from CALLER; get_customer always looks up the
  // person on the call, never a number the model supplies.
  const CALLER = "+15005550006";

  it("reports not found when the caller is not a known customer", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    const result = await executeTool(db, {
      toolName: "get_customer",
      rawInput: {},
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    expect(result).toEqual({ success: true, data: { found: false } });
  });

  it("creates a customer, then finds the caller by their own number", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    const created = await executeTool(db, {
      toolName: "create_customer",
      rawInput: { name: "Jane Doe", phone: CALLER },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    expect(created.success).toBe(true);

    const found = await executeTool(db, {
      toolName: "get_customer",
      rawInput: {},
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    expect(found.success).toBe(true);
    if (found.success) {
      expect(found.data).toMatchObject({ found: true, name: "Jane Doe" });
    }
  });

  it("ignores a phone number supplied by the model and never reveals another customer", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    await executeTool(db, {
      toolName: "create_customer",
      rawInput: { name: "Someone Else", phone: "+14155550101" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });

    const result = await executeTool(db, {
      toolName: "get_customer",
      rawInput: { phone: "+14155550101" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    expect(result).toEqual({ success: true, data: { found: false } });
  });

  it("returns the existing customer instead of erroring on a duplicate phone", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    await executeTool(db, {
      toolName: "create_customer",
      rawInput: { name: "Jane Doe", phone: "+14155550102" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    const second = await executeTool(db, {
      toolName: "create_customer",
      rawInput: { name: "Jane Doe Again", phone: "+14155550102" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });

    expect(second.success).toBe(true);
    if (second.success) {
      expect((second.data as { created: boolean }).created).toBe(false);
    }
  });

  it("keeps customers isolated per organization even with the same phone number", async () => {
    const { orgA, agentA, callA, orgB, agentB, callB } = await seedOrgAndAgent();
    await executeTool(db, {
      toolName: "create_customer",
      rawInput: { name: "Org A's customer", phone: CALLER },
      context: ctx(orgA.id, agentA.id, callA.id),
    });

    const foundInB = await executeTool(db, {
      toolName: "get_customer",
      rawInput: {},
      context: ctx(orgB.id, agentB.id, callB.id),
    });
    expect(foundInB).toEqual({ success: true, data: { found: false } });
  });

  it("reports caller_id_unavailable for a withheld caller ID", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    await db.update(calls).set({ fromNumber: "anonymous" }).where(eq(calls.id, callA.id));

    const result = await executeTool(db, {
      toolName: "get_customer",
      rawInput: {},
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    expect(result).toEqual({
      success: true,
      data: { found: false, reason: "caller_id_unavailable" },
    });
  });

  it("stores the HubSpot contact id after syncing a new customer", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    vi.mocked(syncHubSpotContactIfConnected).mockResolvedValue("hs-contact-1");

    const result = await executeTool(db, {
      toolName: "create_customer",
      rawInput: { name: "Sam Rivera", phone: "+14155550111" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    const [customer] = await db
      .select()
      .from(customers)
      .where(eq(customers.phone, "+14155550111"));

    expect(result.success).toBe(true);
    expect(customer.hubspotContactId).toBe("hs-contact-1");
  });

  it("rejects a malformed phone number before touching the database", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    const result = await executeTool(db, {
      toolName: "create_customer",
      rawInput: { name: "Bad Number", phone: "not-a-phone-number" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    expect(result.success).toBe(false);
  });
});

describe("check_availability / book_appointment", () => {
  it("offers slots within business hours on a day with no bookings", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    const result = await executeTool(db, {
      toolName: "check_availability",
      rawInput: { date: "2026-10-12" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    expect(result.success).toBe(true);
    if (result.success) {
      const data = result.data as { availableSlots: string[] };
      expect(data.availableSlots.length).toBeGreaterThan(0);
      expect(data.availableSlots[0]).toContain("2026-10-12");
    }
  });

  it("excludes slots that overlap Google Calendar busy events", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    vi.mocked(getGoogleCalendarBusyIntervals).mockResolvedValue([
      {
        start: new Date("2026-10-12T10:00:00.000Z"),
        end: new Date("2026-10-12T11:00:00.000Z"),
      },
    ]);

    const result = await executeTool(db, {
      toolName: "check_availability",
      rawInput: { date: "2026-10-12" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });

    expect(result.success).toBe(true);
    if (result.success) {
      const data = result.data as { availableSlots: string[] };
      expect(data.availableSlots).not.toContain("2026-10-12T10:00:00.000Z");
      expect(data.availableSlots).not.toContain("2026-10-12T10:30:00.000Z");
      expect(data.availableSlots).toContain("2026-10-12T11:00:00.000Z");
    }
  });

  it("books an appointment and removes that slot from later availability", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    const booking = await executeTool(db, {
      toolName: "book_appointment",
      rawInput: {
        customerName: "Sam Rivera",
        customerPhone: "+14155550104",
        scheduledAt: "2026-10-13T15:00:00.000Z",
        durationMinutes: 30,
      },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    expect(booking.success).toBe(true);
    if (booking.success) {
      expect((booking.data as { booked: boolean }).booked).toBe(true);
    }
    expect(createGoogleCalendarEvent).toHaveBeenCalledOnce();
    const [storedAppointment] = await db
      .select({ googleEventId: appointments.googleEventId })
      .from(appointments);
    expect(storedAppointment.googleEventId).toBe("google-event-id");

    const availability = await executeTool(db, {
      toolName: "check_availability",
      rawInput: { date: "2026-10-13" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    if (availability.success) {
      const data = availability.data as { availableSlots: string[] };
      expect(data.availableSlots).not.toContain("2026-10-13T15:00:00.000Z");
    }
  });

  it("refuses to double-book the same slot", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    const params = {
      customerName: "Sam Rivera",
      customerPhone: "+14155550105",
      scheduledAt: "2026-10-14T10:00:00.000Z",
      durationMinutes: 30,
    };
    await executeTool(db, { toolName: "book_appointment", rawInput: params, context: ctx(orgA.id, agentA.id, callA.id) });
    const second = await executeTool(db, {
      toolName: "book_appointment",
      rawInput: { ...params, customerPhone: "+14155550106" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });

    expect(second.success).toBe(true);
    if (second.success) {
      expect(second.data).toEqual({ booked: false, reason: "slot_unavailable" });
    }
  });

  it("keeps availability isolated per organization", async () => {
    const { orgA, agentA, callA, orgB, agentB, callB } = await seedOrgAndAgent();
    await executeTool(db, {
      toolName: "book_appointment",
      rawInput: {
        customerName: "Org A customer",
        customerPhone: "+14155550107",
        scheduledAt: "2026-10-15T09:00:00.000Z",
        durationMinutes: 30,
      },
      context: ctx(orgA.id, agentA.id, callA.id),
    });

    const availabilityForB = await executeTool(db, {
      toolName: "check_availability",
      rawInput: { date: "2026-10-15" },
      context: ctx(orgB.id, agentB.id, callB.id),
    });
    if (availabilityForB.success) {
      const data = availabilityForB.data as { availableSlots: string[] };
      expect(data.availableSlots).toContain("2026-10-15T09:00:00.000Z");
    }
  });

  it("does not book a slot already occupied in Google Calendar", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    vi.mocked(getGoogleCalendarBusyIntervals).mockResolvedValue([
      {
        start: new Date("2026-10-14T10:00:00.000Z"),
        end: new Date("2026-10-14T10:30:00.000Z"),
      },
    ]);

    const result = await executeTool(db, {
      toolName: "book_appointment",
      rawInput: {
        customerName: "Sam Rivera",
        customerPhone: "+14155550108",
        scheduledAt: "2026-10-14T10:00:00.000Z",
        durationMinutes: 30,
      },
      context: ctx(orgA.id, agentA.id, callA.id),
    });

    expect(result).toEqual({
      success: true,
      data: { booked: false, reason: "slot_unavailable" },
    });
    expect(createGoogleCalendarEvent).not.toHaveBeenCalled();
  });
});

describe("business hours and time zones", () => {
  async function setSchedule(organizationId: string, values: Partial<typeof organizations.$inferInsert>) {
    await db.update(organizations).set(values).where(eq(organizations.id, organizationId));
  }

  it("offers slots in the workspace's local time zone", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    await setSchedule(orgA.id, { timezone: "America/New_York" });

    const result = await executeTool(db, {
      toolName: "check_availability",
      rawInput: { date: "2026-10-12" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });

    expect(result.success).toBe(true);
    if (result.success) {
      const data = result.data as {
        timezone: string;
        today: string;
        availableSlots: string[];
        slots: Array<{ startsAt: string; label: string }>;
      };
      expect(data.timezone).toBe("America/New_York");
      expect(data.today).toBe("2026-10-01");
      // 9:00 EDT is 13:00 UTC; the last 30-minute slot starts at 16:30 EDT.
      expect(data.availableSlots[0]).toBe("2026-10-12T13:00:00.000Z");
      expect(data.availableSlots.at(-1)).toBe("2026-10-12T20:30:00.000Z");
      expect(data.slots[0].label).toContain("9:00");
      expect(data.slots[0].label).toContain("EDT");
    }
  });

  it("follows daylight saving time across the November change", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    await setSchedule(orgA.id, { timezone: "America/New_York" });
    vi.setSystemTime(new Date("2026-11-02T12:00:00.000Z"));

    const result = await executeTool(db, {
      toolName: "check_availability",
      rawInput: { date: "2026-11-03" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    if (result.success) {
      const data = result.data as { availableSlots: string[] };
      expect(data.availableSlots[0]).toBe("2026-11-03T14:00:00.000Z");
    }
  });

  it("defaults to today and hides slots that have already started", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    await setSchedule(orgA.id, { timezone: "America/Chicago" });
    // Monday 2026-10-12, 11:10 CDT.
    vi.setSystemTime(new Date("2026-10-12T16:10:00.000Z"));

    const result = await executeTool(db, {
      toolName: "check_availability",
      rawInput: {},
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    if (result.success) {
      const data = result.data as { date: string; availableSlots: string[] };
      expect(data.date).toBe("2026-10-12");
      // First remaining slot is 11:30 CDT = 16:30 UTC.
      expect(data.availableSlots[0]).toBe("2026-10-12T16:30:00.000Z");
    }
  });

  it("returns no slots on a day the business is closed", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    const result = await executeTool(db, {
      toolName: "check_availability",
      rawInput: { date: "2026-10-17" }, // Saturday
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    if (result.success) {
      expect((result.data as { availableSlots: string[] }).availableSlots).toEqual([]);
    }
  });

  it("refuses to book in the past", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    const result = await executeTool(db, {
      toolName: "book_appointment",
      rawInput: {
        customerName: "Sam Rivera",
        customerPhone: "+14155550120",
        scheduledAt: "2026-09-28T10:00:00.000Z",
      },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    expect(result).toEqual({ success: true, data: { booked: false, reason: "in_the_past" } });
    expect(createGoogleCalendarEvent).not.toHaveBeenCalled();
  });

  it("refuses to book outside local business hours", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    await setSchedule(orgA.id, { timezone: "America/Los_Angeles" });
    // 10:00 UTC is 3:00 PDT — inside the old fixed UTC window, but the
    // middle of the night for a business in Los Angeles.
    const result = await executeTool(db, {
      toolName: "book_appointment",
      rawInput: {
        customerName: "Sam Rivera",
        customerPhone: "+14155550121",
        scheduledAt: "2026-10-13T10:00:00.000Z",
      },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    expect(result).toEqual({
      success: true,
      data: { booked: false, reason: "outside_business_hours" },
    });
  });

  it("refuses to book on a closed day and allows a configured weekend", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    const saturdayTen = {
      customerName: "Sam Rivera",
      customerPhone: "+14155550122",
      scheduledAt: "2026-10-17T10:00:00.000Z",
    };
    const closed = await executeTool(db, {
      toolName: "book_appointment",
      rawInput: saturdayTen,
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    expect(closed).toEqual({ success: true, data: { booked: false, reason: "outside_business_hours" } });

    await setSchedule(orgA.id, { businessDays: [1, 2, 3, 4, 5, 6] });
    const open = await executeTool(db, {
      toolName: "book_appointment",
      rawInput: saturdayTen,
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    expect(open.success).toBe(true);
    if (open.success) {
      expect((open.data as { booked: boolean }).booked).toBe(true);
    }
  });
});

describe("create_job", () => {
  it("fails cleanly when the customer doesn't exist yet", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    const result = await executeTool(db, {
      toolName: "create_job",
      rawInput: { customerPhone: "+14155550199", description: "Fix the sink" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    expect(result.success).toBe(false);
  });

  it("creates a job for an existing customer", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    await executeTool(db, {
      toolName: "create_customer",
      rawInput: { name: "Sam Rivera", phone: "+14155550108" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });

    const job = await executeTool(db, {
      toolName: "create_job",
      rawInput: { customerPhone: "+14155550108", description: "Replace water heater" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    expect(job.success).toBe(true);
    if (job.success) {
      expect((job.data as { status: string }).status).toBe("open");
    }
  });

  it("syncs jobs as HubSpot deals associated with the customer contact", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    vi.mocked(syncHubSpotContactIfConnected).mockResolvedValue("hs-contact-2");
    vi.mocked(createHubSpotDealIfConnected).mockResolvedValue("hs-deal-2");
    await executeTool(db, {
      toolName: "create_customer",
      rawInput: { name: "Sam Rivera", phone: "+14155550112" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });

    const result = await executeTool(db, {
      toolName: "create_job",
      rawInput: { customerPhone: "+14155550112", description: "Repair furnace" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    const [job] = await db.select().from(jobs);

    expect(result.success).toBe(true);
    expect(createHubSpotDealIfConnected).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        organizationId: orgA.id,
        contactId: "hs-contact-2",
        description: "Repair furnace",
      }),
    );
    expect(job.hubspotDealId).toBe("hs-deal-2");
  });

  it("removes the local job when a connected HubSpot deal cannot be created", async () => {
    const { orgA, agentA, callA } = await seedOrgAndAgent();
    vi.mocked(syncHubSpotContactIfConnected).mockResolvedValue("hs-contact-3");
    vi.mocked(createHubSpotDealIfConnected).mockRejectedValue(new Error("HubSpot unavailable"));
    await executeTool(db, {
      toolName: "create_customer",
      rawInput: { name: "Sam Rivera", phone: "+14155550113" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });

    const result = await executeTool(db, {
      toolName: "create_job",
      rawInput: { customerPhone: "+14155550113", description: "Repair furnace" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    expect(result.success).toBe(false);
    expect(await db.select().from(jobs)).toHaveLength(0);
  });

  it("refuses to link a job to another organization's appointment", async () => {
    const { orgA, agentA, callA, orgB, agentB, callB } = await seedOrgAndAgent();
    await executeTool(db, {
      toolName: "create_customer",
      rawInput: { name: "Org A customer", phone: "+14155550109" },
      context: ctx(orgA.id, agentA.id, callA.id),
    });
    const bookingInB = await executeTool(db, {
      toolName: "book_appointment",
      rawInput: {
        customerName: "Org B customer",
        customerPhone: "+14155550110",
        scheduledAt: "2026-10-16T11:00:00.000Z",
      },
      context: ctx(orgB.id, agentB.id, callB.id),
    });
    expect(bookingInB.success).toBe(true);
    const appointmentIdInB = (bookingInB as { success: true; data: { appointmentId: string } }).data
      .appointmentId;

    const job = await executeTool(db, {
      toolName: "create_job",
      rawInput: {
        customerPhone: "+14155550109",
        description: "Should not link",
        appointmentId: appointmentIdInB,
      },
      context: ctx(orgA.id, agentA.id, callA.id),
    });

    expect(job.success).toBe(false);
  });
});

describe("tool JSON-schema generation", () => {
  it("builds a Vapi tools array covering every registered tool", async () => {
    const { buildVapiToolDefinitions } = await import("@/server/tools/registry");
    const definitions = buildVapiToolDefinitions();
    const names = definitions.map((d) => d.function.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "get_customer",
        "create_customer",
        "check_availability",
        "book_appointment",
        "create_job",
        "send_sms",
        "transfer_call",
      ]),
    );
  });
});

// Referenced so the appointments table import isn't flagged unused if a
// future edit trims a direct query above.
void appointments;
