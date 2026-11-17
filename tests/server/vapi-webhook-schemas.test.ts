import { describe, expect, it } from "vitest";
import {
  endedReasonOf,
  normalizeToolCall,
  vapiToolCallsSchema,
  vapiEndOfCallReportSchema,
  vapiEnvelopeSchema,
  vapiStatusUpdateSchema,
  vapiTranscriptSchema,
} from "@/server/integrations/vapi/webhook-schemas";

describe("Vapi webhook payload validation", () => {
  it("accepts a well-formed envelope", () => {
    const result = vapiEnvelopeSchema.safeParse({ message: { type: "status-update" } });
    expect(result.success).toBe(true);
  });

  it("rejects a payload with no message field", () => {
    const result = vapiEnvelopeSchema.safeParse({ notMessage: true });
    expect(result.success).toBe(false);
  });

  it("rejects a payload that isn't an object at all", () => {
    expect(vapiEnvelopeSchema.safeParse("just a string").success).toBe(false);
    expect(vapiEnvelopeSchema.safeParse(null).success).toBe(false);
  });

  it("parses a valid status-update message and ignores unknown extra fields", () => {
    const result = vapiStatusUpdateSchema.safeParse({
      message: {
        type: "status-update",
        status: "in-progress",
        call: { id: "call-1" },
        somethingVapiAddsLater: "should not break parsing",
      },
    });
    expect(result.success).toBe(true);
  });

  it("rejects a status-update with an unrecognized status value", () => {
    const result = vapiStatusUpdateSchema.safeParse({
      message: { type: "status-update", status: "not-a-real-status", call: { id: "call-1" } },
    });
    expect(result.success).toBe(false);
  });

  it("parses a valid transcript message", () => {
    const result = vapiTranscriptSchema.safeParse({
      message: {
        type: "transcript",
        role: "user",
        transcript: "I need help with my order",
        transcriptType: "final",
        call: { id: "call-1" },
      },
    });
    expect(result.success).toBe(true);
  });

  it("rejects a transcript message missing required fields", () => {
    const result = vapiTranscriptSchema.safeParse({
      message: { type: "transcript", call: { id: "call-1" } },
    });
    expect(result.success).toBe(false);
  });

  it("parses a valid end-of-call-report", () => {
    const result = vapiEndOfCallReportSchema.safeParse({
      message: {
        type: "end-of-call-report",
        call: { id: "call-1", endedReason: "customer-ended-call" },
        durationSeconds: 42,
        summary: "Customer asked about order status.",
      },
    });
    expect(result.success).toBe(true);
  });

  it("rejects an end-of-call-report missing the call object", () => {
    const result = vapiEndOfCallReportSchema.safeParse({
      message: { type: "end-of-call-report" },
    });
    expect(result.success).toBe(false);
  });
});

describe("Vapi tool-calls shapes", () => {
  const parse = (toolCallList: unknown[]) =>
    vapiToolCallsSchema.parse({
      message: { type: "tool-calls", call: { id: "call-1" }, toolCallList },
    }).message.toolCallList.map(normalizeToolCall);

  it("accepts the flat shape with parameters", () => {
    expect(parse([{ id: "t1", name: "check_availability", parameters: { date: "2026-11-18" } }])).toEqual([
      { id: "t1", name: "check_availability", input: { date: "2026-11-18" } },
    ]);
  });

  it("accepts the OpenAI-style function shape with JSON-string arguments", () => {
    expect(
      parse([{ id: "t2", type: "function", function: { name: "send_sms", arguments: "{\"body\":\"Booked!\"}" } }]),
    ).toEqual([{ id: "t2", name: "send_sms", input: { body: "Booked!" } }]);
  });

  it("accepts function arguments that are already an object, and no arguments at all", () => {
    expect(
      parse([
        { id: "t3", type: "function", function: { name: "get_customer", arguments: {} } },
        { id: "t4", type: "function", function: { name: "get_customer" } },
      ]),
    ).toEqual([
      { id: "t3", name: "get_customer", input: {} },
      { id: "t4", name: "get_customer", input: {} },
    ]);
  });

  it("keeps the call going when an entry has no tool name", () => {
    expect(parse([{ id: "t5" }])).toEqual([{ id: "t5", name: null, input: {} }]);
  });
});

describe("end-of-call ended reason", () => {
  it("reads endedReason from the message, falling back to the call", () => {
    const onMessage = vapiEndOfCallReportSchema.parse({
      message: { type: "end-of-call-report", endedReason: "voicemail", call: { id: "c1" } },
    }).message;
    const onCall = vapiEndOfCallReportSchema.parse({
      message: { type: "end-of-call-report", call: { id: "c1", endedReason: "customer-did-not-answer" } },
    }).message;
    expect(endedReasonOf(onMessage)).toBe("voicemail");
    expect(endedReasonOf(onCall)).toBe("customer-did-not-answer");
  });
});
