import { and, count, eq } from "drizzle-orm";
import { z } from "zod";
import { toolExecutions } from "@/db/schema";
import { getCounterpartNumberForTool } from "@/server/tools/helpers";
import { sendSms } from "@/server/integrations/twilio/sms";
import type { ToolDefinition } from "@/server/tools/types";

// A runaway/prompt-injected conversation must not be able to blast SMS
// out from the organization's number indefinitely — cap it per call.
const MAX_SMS_PER_CALL = 3;

// Deliberately no destination field: a text can only go to the person on
// this call. A model-chosen recipient would let a prompt-injected call
// use the business's number to spam or pump SMS to arbitrary numbers.
const inputSchema = z.object({
  body: z.string().min(1).max(480),
});

export const sendSmsTool: ToolDefinition<z.infer<typeof inputSchema>> = {
  name: "send_sms",
  description:
    "Send a text message to the person on this call (their own phone number), from this business's phone number — e.g. a booking confirmation. Takes only the message body. Limited to a small number of messages per call.",
  inputSchema,
  async handler(db, input, context) {
    const resolved = await getCounterpartNumberForTool(db, {
      organizationId: context.organizationId,
      callId: context.callId,
    });
    if (!resolved) {
      return { success: false, error: "Could not resolve this call." };
    }
    if (!resolved.businessNumber) {
      return { success: false, error: "This business has no sender number configured." };
    }
    if (!resolved.counterpartNumber) {
      return { success: false, error: "The caller's number is withheld, so a text can't be sent." };
    }

    const [{ value: sentThisCall }] = await db
      .select({ value: count() })
      .from(toolExecutions)
      .where(
        and(
          eq(toolExecutions.callId, context.callId),
          eq(toolExecutions.toolName, "send_sms"),
          eq(toolExecutions.status, "success"),
        ),
      );

    if (sentThisCall >= MAX_SMS_PER_CALL) {
      return { success: false, error: "SMS limit reached for this call." };
    }

    try {
      const result = await sendSms({
        to: resolved.counterpartNumber,
        from: resolved.businessNumber,
        body: input.body,
      });
      return { success: true, outcome: "sms_sent", data: { messageSid: result.messageSid, status: result.status } };
    } catch (error) {
      console.error("[tools/send_sms] Twilio send failed", error);
      return { success: false, error: "Couldn't send the text message right now." };
    }
  },
};
