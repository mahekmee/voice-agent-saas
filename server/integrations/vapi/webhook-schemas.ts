import * as z from "zod";

/**
 * Every Vapi server message is `{ message: { type, ... } }`. We only
 * strictly validate the fields Phase 1 actually reads, and use
 * `.passthrough()` everywhere else — Vapi documents that payloads can
 * gain fields over time, and validation should not break just because
 * an unrecognized one shows up (see Twilio's own equivalent guidance
 * about evolving webhook parameters — the same caution applies here).
 */
const callRefSchema = z.object({ id: z.string() }).passthrough();

export const vapiEnvelopeSchema = z.object({
  message: z.object({ type: z.string() }).passthrough(),
});

export const vapiStatusUpdateSchema = z.object({
  message: z
    .object({
      type: z.literal("status-update"),
      status: z.enum(["queued", "ringing", "in-progress", "forwarding", "ended"]),
      call: callRefSchema,
      timestamp: z.number().optional(),
    })
    .passthrough(),
});

export const vapiTranscriptSchema = z.object({
  message: z
    .object({
      type: z.literal("transcript"),
      role: z.enum(["user", "assistant"]),
      transcript: z.string(),
      transcriptType: z.enum(["partial", "final"]),
      call: callRefSchema,
    })
    .passthrough(),
});

export const vapiEndOfCallReportSchema = z.object({
  message: z
    .object({
      type: z.literal("end-of-call-report"),
      call: z
        .object({
          id: z.string(),
          status: z.string().optional(),
          endedReason: z.string().optional(),
        })
        .passthrough(),
      // Vapi reports why the call ended on the message itself; older
      // payloads carried it on `call`. Read both (see endedReasonOf).
      endedReason: z.string().optional(),
      transcript: z.string().optional(),
      summary: z.string().optional(),
      durationSeconds: z.number().optional(),
      timestamp: z.number().optional(),
      analysis: z.object({ summary: z.string().optional() }).passthrough().optional(),
    })
    .passthrough(),
});

/**
 * One entry of a `tool-calls` message. Vapi has sent two shapes: a flat
 * `{ id, name, parameters | arguments }`, and the OpenAI-style
 * `{ id, type: "function", function: { name, arguments } }` where
 * `arguments` may be a JSON string. Both are accepted here and folded
 * into one shape by `normalizeToolCall`, so neither form fails the
 * whole request mid-call.
 */
const toolCallSchema = z
  .object({
    id: z.string(),
    name: z.string().optional(),
    parameters: z.unknown().optional(),
    arguments: z.unknown().optional(),
    function: z
      .object({ name: z.string(), arguments: z.unknown().optional() })
      .passthrough()
      .optional(),
  })
  .passthrough();

export const vapiToolCallsSchema = z.object({
  message: z
    .object({
      type: z.literal("tool-calls"),
      call: callRefSchema,
      toolCallList: z.array(toolCallSchema),
    })
    .passthrough(),
});

export interface NormalizedToolCall {
  id: string;
  name: string | null;
  input: unknown;
}

function parseArguments(value: unknown): unknown {
  if (typeof value !== "string") return value ?? {};
  try {
    return JSON.parse(value);
  } catch {
    // Not JSON: pass it through and let the tool's own schema reject it.
    return value;
  }
}

export function normalizeToolCall(toolCall: z.infer<typeof toolCallSchema>): NormalizedToolCall {
  const name = toolCall.name ?? toolCall.function?.name ?? null;
  const raw = toolCall.parameters ?? toolCall.arguments ?? toolCall.function?.arguments;
  return { id: toolCall.id, name, input: parseArguments(raw) };
}

/** Why the call ended, wherever this payload put it. */
export function endedReasonOf(
  message: z.infer<typeof vapiEndOfCallReportSchema>["message"],
): string | undefined {
  return message.endedReason ?? message.call.endedReason;
}

export type VapiEnvelope = z.infer<typeof vapiEnvelopeSchema>;
