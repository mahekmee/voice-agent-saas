import { and, eq } from "drizzle-orm";
import type { Database } from "@/db";
import { calls, phoneNumbers } from "@/db/schema";
import type { Call } from "@/db/schema";

/**
 * Re-checks that the call belongs to the organization in the trusted
 * ToolContext even though `callId` itself was never supplied by the
 * LLM (it comes from the webhook route's own lookup) — defense in
 * depth costs one indexed query and means a tool handler never has to
 * take that invariant on faith.
 */
export async function getCallForTool(
  db: Database,
  params: { organizationId: string; callId: string },
): Promise<Call | null> {
  const [call] = await db
    .select()
    .from(calls)
    .where(and(eq(calls.id, params.callId), eq(calls.organizationId, params.organizationId)))
    .limit(1);
  return call ?? null;
}

const E164 = /^\+[1-9]\d{1,14}$/;

/**
 * The phone number of the person on the other end of this call, taken
 * from OUR call row — never from the LLM. For an inbound call that is the
 * caller (`from`); for an outbound call it is the dialled contact (`to`).
 * Whichever side is not the business's own registered number is the
 * counterpart. Returns null when the caller ID was withheld or is not a
 * real E.164 number (Twilio reports e.g. "anonymous" or "+266696687").
 */
export async function getCounterpartNumberForTool(
  db: Database,
  params: { organizationId: string; callId: string },
): Promise<{ call: Call; businessNumber: string | null; counterpartNumber: string | null } | null> {
  const call = await getCallForTool(db, params);
  if (!call) return null;

  const [phoneNumber] = await db
    .select({ e164Number: phoneNumbers.e164Number })
    .from(phoneNumbers)
    .where(
      and(
        eq(phoneNumbers.id, call.phoneNumberId),
        eq(phoneNumbers.organizationId, params.organizationId),
      ),
    )
    .limit(1);
  const businessNumber = phoneNumber?.e164Number ?? null;

  const candidate = call.fromNumber === businessNumber ? call.toNumber : call.fromNumber;
  const counterpartNumber =
    E164.test(candidate) && candidate !== businessNumber && candidate !== "+266696687"
      ? candidate
      : null;

  return { call, businessNumber, counterpartNumber };
}
