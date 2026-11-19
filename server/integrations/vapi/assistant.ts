import "server-only";
import type { Agent } from "@/db/schema";
import { vapiRequest } from "@/server/integrations/vapi/client";
import { buildVapiToolDefinitions, type VapiFunctionDefinition } from "@/server/tools/registry";
import { ensureToolsRegistered } from "@/server/tools/definitions";
import { buildDisclosureGreeting, CALL_GUIDANCE } from "@/server/tools/call-guidance";

interface VapiVoiceConfig {
  provider: string;
  voiceId: string;
}

function isVapiVoiceConfig(value: unknown): value is VapiVoiceConfig {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Record<string, unknown>).provider === "string" &&
    typeof (value as Record<string, unknown>).voiceId === "string"
  );
}

export interface VapiAssistantPayload {
  name: string;
  firstMessage?: string;
  model: {
    provider: "openai";
    model: string;
    messages: Array<{ role: "system"; content: string }>;
    tools?: VapiFunctionDefinition[];
    toolIds?: string[];
  };
  voice?: VapiVoiceConfig;
  transcriber?: { provider: "deepgram"; language: string };
  maxDurationSeconds: number;
  /**
   * Where Vapi sends this assistant's events and tool calls. `secret` is
   * sent back by Vapi as the `x-vapi-secret` header on every request.
   * It must be set here: a server URL set on the assistant through the
   * API takes precedence over the org-level Server URL, and Vapi then
   * does not attach the org's dashboard credential, so without `secret`
   * every webhook would arrive unauthenticated and be rejected with 401.
   */
  server: { url: string; secret?: string };
}

/**
 * Hard ceiling on a single call's length. A phone receptionist call is a
 * few minutes; this stops a stuck or abusive call from running for hours
 * on the platform's Vapi/Twilio/LLM accounts.
 */
export const MAX_CALL_DURATION_SECONDS = 15 * 60;

/**
 * Pure mapping from our stored Agent config to Vapi's assistant shape —
 * kept separate from the actual HTTP call so it can be unit tested
 * without network access or credentials.
 *
 * Fields NOT stored on our Agent (LLM choice) get a fixed, documented
 * default for Phase 1 rather than being invented per call; `voice` and
 * `transcriber` are omitted entirely when the agent hasn't configured
 * them, so Vapi's own account defaults apply instead of us guessing a
 * voice/model id that might not exist on the caller's Vapi account.
 *
 * `model.tools` is the full, fixed tool registry (server/tools/) — see
 * that directory for what each tool does and how it's authorized. Every
 * synced assistant gets every registered tool; there is no per-agent
 * tool selection in Phase 1.1.
 */
export function buildAssistantPayload(
  agent: Agent,
  serverUrl: string,
  knowledgeToolId?: string | null,
  options: { businessName?: string | null; webhookSecret?: string } = {},
): VapiAssistantPayload {
  ensureToolsRegistered();

  const basePrompt = agent.systemPrompt?.trim() || `You are ${agent.name}, a helpful phone assistant.`;
  const hasKnowledgeTool = Boolean(knowledgeToolId);
  const knowledgeGuidance = hasKnowledgeTool
    ? "\n\nUse the knowledge base query tool to answer relevant questions about the company. If the documents do not contain the answer, say you don't know rather than guessing."
    : "";
  const payload: VapiAssistantPayload = {
    name: agent.name,
    firstMessage: buildDisclosureGreeting(options.businessName),
    model: {
      provider: "openai",
      model: "gpt-4o-mini",
      messages: [
        {
          role: "system",
          content: `${basePrompt}${knowledgeGuidance}\n\n${CALL_GUIDANCE}`,
        },
      ],
      tools: buildVapiToolDefinitions(),
    },
    maxDurationSeconds: MAX_CALL_DURATION_SECONDS,
    server: options.webhookSecret ? { url: serverUrl, secret: options.webhookSecret } : { url: serverUrl },
  };

  if (knowledgeToolId !== undefined) {
    payload.model.toolIds = knowledgeToolId ? [knowledgeToolId] : [];
  }

  if (isVapiVoiceConfig(agent.voiceConfig)) {
    payload.voice = agent.voiceConfig;
  }

  if (agent.language) {
    payload.transcriber = { provider: "deepgram", language: agent.language };
  }

  return payload;
}

interface VapiAssistantResponse {
  id: string;
}

/**
 * Creates the assistant on Vapi if the agent has never been synced
 * (`vapiAssistantId` is null), otherwise PATCHes the existing one.
 * Returns the Vapi assistant id to store on the Agent row — the caller
 * (server/services/agent.service.ts) is responsible for persisting it.
 *
 * NOT unit tested against the real Vapi API in this environment — no
 * live VAPI_PRIVATE_API_KEY was available. `buildAssistantPayload`
 * above (the part that doesn't need network access) is tested instead.
 */
export async function syncAssistantWithVapi(
  agent: Agent,
  serverUrl: string,
  knowledgeToolId?: string | null,
  options: { businessName?: string | null } = {},
): Promise<string> {
  const webhookSecret = process.env.VAPI_WEBHOOK_SECRET;
  if (!webhookSecret) {
    throw new Error(
      "VAPI_WEBHOOK_SECRET is not set. Set it before syncing an agent: Vapi sends it back on every webhook, and SageLine rejects webhooks without it.",
    );
  }
  const payload = buildAssistantPayload(agent, serverUrl, knowledgeToolId, { ...options, webhookSecret });

  const response = agent.vapiAssistantId
    ? await vapiRequest<VapiAssistantResponse>(`/assistant/${agent.vapiAssistantId}`, {
        method: "PATCH",
        body: payload,
      })
    : await vapiRequest<VapiAssistantResponse>("/assistant", {
        method: "POST",
        body: payload,
      });

  return response.id;
}
