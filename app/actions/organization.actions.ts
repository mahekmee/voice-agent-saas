"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { createSessionCookie } from "@/lib/session";
import { requireCurrentContext, requireCurrentUser } from "@/server/auth/current-user";
import { AppError } from "@/server/errors";
import * as z from "zod";
import {
  provisionWorkspace,
  requireMembership,
  updateBusinessSchedule,
} from "@/server/services/organization.service";
import { businessScheduleSchema } from "@/server/validation/business-hours";
import { isValidTimeZone } from "@/lib/timezone";
import { setMonthlyMinuteLimit } from "@/server/services/usage.service";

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

const provisionWorkspaceSchema = z.object({
  name: z.string().trim().min(2, "Enter the client's business name.").max(100),
  timezone: z
    .string()
    .trim()
    .refine(isValidTimeZone, "Choose a valid time zone, e.g. America/Chicago."),
});

export type ProvisionWorkspaceFormState =
  | { message?: string; errors?: Record<string, string[] | undefined> }
  | undefined;

/** Platform operators only: create a client workspace and switch into it. */
export async function provisionWorkspaceAction(
  _previous: ProvisionWorkspaceFormState,
  formData: FormData,
): Promise<ProvisionWorkspaceFormState> {
  const parsed = provisionWorkspaceSchema.safeParse({
    name: formData.get("name"),
    timezone: formData.get("timezone"),
  });
  if (!parsed.success) {
    return { errors: parsed.error.flatten().fieldErrors };
  }

  const user = await requireCurrentUser();
  let organizationId: string;
  try {
    const organization = await provisionWorkspace(db, {
      userId: user.id,
      name: parsed.data.name,
      timezone: parsed.data.timezone,
    });
    organizationId = organization.id;
  } catch (error) {
    if (error instanceof AppError) {
      return { message: error.message };
    }
    throw error;
  }

  await createSessionCookie({ userId: user.id, activeOrganizationId: organizationId });
  redirect("/settings");
}

const minuteLimitSchema = z.object({
  limitMinutes: z.coerce
    .number()
    .int("Enter a whole number of minutes.")
    .min(0, "The limit can't be negative.")
    .max(100_000, "That limit is unrealistically high."),
});

export type MinuteLimitFormState =
  | { ok?: boolean; message?: string; errors?: Record<string, string[] | undefined> }
  | undefined;

/** Platform operators only: set the active workspace's monthly minute limit. */
export async function updateMonthlyMinuteLimitAction(
  _previous: MinuteLimitFormState,
  formData: FormData,
): Promise<MinuteLimitFormState> {
  const parsed = minuteLimitSchema.safeParse({ limitMinutes: formData.get("limitMinutes") });
  if (!parsed.success) {
    return { errors: parsed.error.flatten().fieldErrors };
  }

  const { user, organizationId } = await requireCurrentContext();
  try {
    await setMonthlyMinuteLimit(db, {
      organizationId,
      userId: user.id,
      limitMinutes: parsed.data.limitMinutes,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return { message: error.message };
    }
    throw error;
  }

  revalidatePath("/settings");
  return { ok: true, message: "Monthly limit saved." };
}
