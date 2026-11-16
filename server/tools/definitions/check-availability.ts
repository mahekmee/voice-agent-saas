import { z } from "zod";
import { getAvailableSlots } from "@/server/services/appointment.service";
import type { ToolDefinition } from "@/server/tools/types";
import { formatLocal, minutesToTimeString } from "@/lib/timezone";

const inputSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
    .optional(),
  durationMinutes: z.number().int().min(15).max(240).optional().default(30),
});

export const checkAvailabilityTool: ToolDefinition<z.infer<typeof inputSchema>> = {
  name: "check_availability",
  description:
    "Check open appointment slots on a date (YYYY-MM-DD) in the business's own local time zone. Omit `date` to check today. The result always includes today's date and the business time zone, so call this before discussing any date, and resolve words like 'tomorrow' or 'next Tuesday' from the returned `today`. Each slot has `startsAt` (pass this exact value to book_appointment) and `label` (read this to the caller).",
  inputSchema,
  async handler(db, input, context) {
    const result = await getAvailableSlots(db, {
      organizationId: context.organizationId,
      dateOnly: input.date,
      durationMinutes: input.durationMinutes,
    });
    const { schedule } = result;

    return {
      success: true,
      data: {
        today: result.today,
        timezone: schedule.timezone,
        date: result.date,
        businessHours: `${minutesToTimeString(schedule.businessHoursStartMinutes)}-${minutesToTimeString(schedule.businessHoursEndMinutes)}`,
        durationMinutes: input.durationMinutes,
        availableSlots: result.slots.map((slot) => slot.toISOString()),
        slots: result.slots.map((slot) => ({
          startsAt: slot.toISOString(),
          label: formatLocal(slot, schedule.timezone),
        })),
      },
    };
  },
};
