"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { createSessionCookie } from "@/lib/session";
import { requireCurrentContext, requireCurrentUser } from "@/server/auth/current-user";
import { AppError } from "@/server/errors";
import {
  requireMembership,
  updateBusinessSchedule,
} from "@/server/services/organization.service";
import { businessScheduleSchema } from "@/server/validation/business-hours";

/**
 * Switches which organization the session is "acting as". Re-checks
 * membership server-side rather than trusting the submitted id, so a
 * tampered form can't switch a user into an org they don't belong to.
 */
export async function switchOrganizationAction(formData: FormData): Promise<void> {
  const organizationId = formData.get("organizationId");
  if (typeof organizationId !== "string" || organizationId.length === 0) {
    return;
  }

  const user = await requireCurrentUser();
  await requireMembership(db, { organizationId, userId: user.id });

  await createSessionCookie({ userId: user.id, activeOrganizationId: organizationId });
  redirect("/dashboard");
}

export type BusinessScheduleFormState =
  | { ok?: boolean; message?: string; errors?: Record<string, string[] | undefined> }
  | undefined;

export async function updateBusinessScheduleAction(
  _previous: BusinessScheduleFormState,
  formData: FormData,
): Promise<BusinessScheduleFormState> {
  const parsed = businessScheduleSchema.safeParse({
    timezone: formData.get("timezone"),
    businessHoursStart: formData.get("businessHoursStart"),
    businessHoursEnd: formData.get("businessHoursEnd"),
    businessDays: formData.getAll("businessDays"),
  });
  if (!parsed.success) {
    const errors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      (errors[key] ??= []).push(issue.message);
    }
    return { errors };
  }

  const { user, organizationId } = await requireCurrentContext(["owner", "admin"]);
  try {
    await updateBusinessSchedule(db, {
      organizationId,
      userId: user.id,
      timezone: parsed.data.timezone,
      businessHoursStartMinutes: parsed.data.businessHoursStart,
      businessHoursEndMinutes: parsed.data.businessHoursEnd,
      businessDays: parsed.data.businessDays,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return { message: error.message };
    }
    throw error;
  }

  revalidatePath("/settings");
  return { ok: true, message: "Business hours saved." };
}
