import { describe, expect, it } from "vitest";
import { buildAssistantPayload } from "@/server/integrations/vapi/assistant";
import type { Agent } from "@/db/schema";

function makeAgent(overrides: Partial<Agent> = {}): Agent {
  return {
    id: "agent-1",
    organizationId: "org-1",
    name: "Front Desk Assistant",
    description: null,
    systemPrompt: null,
    voiceConfig: null,
    language: "en",
    status: "draft",
    voiceProvider: "vapi",
    vapiAssistantId: null,
    vapiKnowledgeToolId: null,
    transferNumber: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("buildAssistantPayload", () => {
  it("uses the agent's system prompt when set", () => {
    const agent = makeAgent({ systemPrompt: "You help customers book appointments." });
    const payload = buildAssistantPayload(agent, "https://example.com/api/voice/vapi/events");
    expect(payload.model.messages[0].role).toBe("system");
    expect(payload.model.messages[0].content.startsWith("You help customers book appointments.")).toBe(true);
  });

  it("appends standing date guidance so the model asks for today's date", () => {
    const payload = buildAssistantPayload(makeAgent(), "https://example.com/api/voice/vapi/events");
    expect(payload.model.messages[0].content).toContain("check_availability");
    expect(payload.model.messages[0].content).toContain("today");
  });

  it("routes questions the agent cannot answer to the owner as a callback with the caller's name", () => {
    const content = buildAssistantPayload(makeAgent(), "https://example.com/api/voice/vapi/events").model.messages[0]
      .content;
    expect(content).toContain("If the caller asks something you cannot answer");
    expect(content).toMatch(/ask for it\. Then call request_callback with a reason that gives their name and their question/);
    expect(content).not.toContain("If you do not know an answer, say so instead of guessing.");
  });

  it("caps the length of a single call", () => {
    const payload = buildAssistantPayload(makeAgent(), "https://example.com/api/voice/vapi/events");
    expect(payload.maxDurationSeconds).toBe(15 * 60);
  });

  it("opens every call with an AI and recording disclosure", () => {
    const payload = buildAssistantPayload(
      makeAgent(),
      "https://example.com/api/voice/vapi/events",
      undefined,
      { businessName: "Rivera Plumbing" },
    );
    expect(payload.firstMessage).toContain("Rivera Plumbing");
    expect(payload.firstMessage).toContain("AI assistant");
    expect(payload.firstMessage).toContain("recorded");
  });

  it("falls back to a generic prompt when no system prompt is set", () => {
    const agent = makeAgent({ systemPrompt: null });
    const payload = buildAssistantPayload(agent, "https://example.com/api/voice/vapi/events");
    expect(payload.model.messages[0].content).toContain(agent.name);
  });

  it("omits voice config when the agent hasn't set one, rather than inventing a default", () => {
    const agent = makeAgent({ voiceConfig: null });
    const payload = buildAssistantPayload(agent, "https://example.com/api/voice/vapi/events");
    expect(payload.voice).toBeUndefined();
  });

  it("passes through a well-formed voice config", () => {
    const agent = makeAgent({ voiceConfig: { provider: "11labs", voiceId: "abc123" } });
    const payload = buildAssistantPayload(agent, "https://example.com/api/voice/vapi/events");
    expect(payload.voice).toEqual({ provider: "11labs", voiceId: "abc123" });
  });

  it("always points the server URL at our own webhook endpoint", () => {
    const agent = makeAgent();
    const payload = buildAssistantPayload(agent, "https://example.com/api/voice/vapi/events");
    expect(payload.server).toEqual({ url: "https://example.com/api/voice/vapi/events" });
    expect(payload).not.toHaveProperty("serverUrl");
  });

  it("sends the webhook secret with the server URL so Vapi returns it as x-vapi-secret", () => {
    const payload = buildAssistantPayload(makeAgent(), "https://example.com/api/voice/vapi/events", undefined, {
      webhookSecret: "shh",
    });
    expect(payload.server).toEqual({ url: "https://example.com/api/voice/vapi/events", secret: "shh" });
  });

  it("attaches the knowledge query tool without replacing local tools", () => {
    const payload = buildAssistantPayload(
      makeAgent(),
      "https://example.com/api/voice/vapi/events",
      "vapi-query-tool",
    );

    expect(payload.model.toolIds).toEqual(["vapi-query-tool"]);
    expect(payload.model.tools).toHaveLength(8);
    expect(payload.model.messages[0].content).toContain("knowledge base query tool");
  });

  it("clears attached knowledge tools when syncing without a knowledge base", () => {
    const payload = buildAssistantPayload(
      makeAgent(),
      "https://example.com/api/voice/vapi/events",
      null,
    );

    expect(payload.model.toolIds).toEqual([]);
    expect(payload.model.messages[0].content).not.toContain("knowledge base query tool");
  });
});
