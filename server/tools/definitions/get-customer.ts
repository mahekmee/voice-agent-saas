import { z } from "zod";
import { findCustomerByPhone } from "@/server/services/customer.service";
import { getCounterpartNumberForTool } from "@/server/tools/helpers";
import type { ToolDefinition } from "@/server/tools/types";

// Deliberately no phone-number field: the lookup is always for the
// person on this call. Letting the model choose the number would let any
// caller say "look up +1..." and hear another customer's details.
const inputSchema = z.object({});

export const getCustomerTool: ToolDefinition<z.infer<typeof inputSchema>> = {
  name: "get_customer",
  description:
    "Look up the current caller in this business's records (and connected HubSpot account) using the phone number they are calling from. Takes no arguments. Returns found:false if the caller is not a known customer or their caller ID is withheld.",
  inputSchema,
  async handler(db, _input, context) {
    const resolved = await getCounterpartNumberForTool(db, {
      organizationId: context.organizationId,
      callId: context.callId,
    });
    if (!resolved) {
      return { success: false, error: "Could not resolve this call." };
    }
    if (!resolved.counterpartNumber) {
      return { success: true, data: { found: false, reason: "caller_id_unavailable" } };
    }

    const customer = await findCustomerByPhone(db, {
      organizationId: context.organizationId,
      phone: resolved.counterpartNumber,
    });

    if (!customer) {
      return { success: true, data: { found: false } };
    }

    return {
      success: true,
      data: {
        found: true,
        customerId: customer.id,
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
      },
    };
  },
};
