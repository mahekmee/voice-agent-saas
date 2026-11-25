import { z } from "zod";
import { requestCallback } from "@/server/services/call.service";
import type { ToolDefinition } from "@/server/tools/types";

const inputSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Say briefly what the caller wants.")
    .max(300),
});

/**
 * Puts the call on the owner's "Needs you" list. For callers who want a
 * quote, a decision or a conversation the agent cannot handle, and who
 * do not need to be put through right now (that is transfer_call). The
 * call is identified from the trusted context, never from the input.
 */
export const requestCallbackTool: ToolDefinition<z.infer<typeof inputSchema>> = {
  name: "request_callback",
  description:
    "Ask the business owner to call this caller back, e.g. for a quote, a question you cannot answer, or when the caller prefers to speak to the owner later. Give a short reason the owner will read: the caller's name if you know it, what they want (for a question you could not answer, the question itself), and any time they asked to be called by. The caller's phone number is attached automatically; do not include it. Use transfer_call instead for emergencies or when the caller needs a person right now.",
  inputSchema,
  async handler(db, input, context) {
    const updated = await requestCallback(db, {
      organizationId: context.organizationId,
      callId: context.callId,
      reason: input.reason,
    });
    if (!updated) {
      return { success: false, error: "Could not resolve this call." };
    }
    return {
      success: true,
      outcome: "callback_requested",
      data: { requested: true, reason: input.reason },
    };
  },
};
