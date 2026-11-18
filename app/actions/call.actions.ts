"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { requireCurrentContext } from "@/server/auth/current-user";
import { resolveCallback } from "@/server/services/call.service";

/** "Mark done" on the owner's Needs-you list. */
export async function resolveCallbackAction(formData: FormData): Promise<void> {
  const callId = formData.get("callId");
  if (typeof callId !== "string" || !/^[0-9a-f-]{36}$/i.test(callId)) return;

  const { user, organizationId } = await requireCurrentContext();
  await resolveCallback(db, { organizationId, userId: user.id, callId });
  revalidatePath("/dashboard");
  revalidatePath(`/calls/${callId}`);
}
