import * as z from "zod";
import { isValidTimeZone, timeStringToMinutes } from "@/lib/timezone";

const timeOfDay = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const minutes = timeStringToMinutes(value);
    if (minutes === null) {
      ctx.addIssue({ code: "custom", message: "Use a 24-hour time such as 09:00." });
      return z.NEVER;
    }
    return minutes;
  });

export const businessScheduleSchema = z
  .object({
    timezone: z
      .string()
      .trim()
      .refine(isValidTimeZone, "Choose a valid time zone, e.g. America/Chicago."),
    businessHoursStart: timeOfDay,
    businessHoursEnd: timeOfDay,
    businessDays: z
      .array(z.coerce.number().int().min(1).max(7))
      .min(1, "Pick at least one business day.")
      .transform((days) => [...new Set(days)].sort((a, b) => a - b)),
  })
  .refine((value) => value.businessHoursEnd - value.businessHoursStart >= 30, {
    message: "Closing time must be at least 30 minutes after opening time.",
    path: ["businessHoursEnd"],
  });

export type BusinessScheduleInput = z.infer<typeof businessScheduleSchema>;
