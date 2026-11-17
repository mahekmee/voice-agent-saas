import { describe, expect, it } from "vitest";
import { businessScheduleSchema } from "@/server/validation/business-hours";

describe("businessScheduleSchema", () => {
  it("parses local hours into minutes and de-duplicates days", () => {
    const parsed = businessScheduleSchema.parse({
      timezone: "America/Chicago",
      businessHoursStart: "08:30",
      businessHoursEnd: "18:00",
      businessDays: ["5", "1", "1", "3"],
    });
    expect(parsed).toEqual({
      timezone: "America/Chicago",
      businessHoursStart: 510,
      businessHoursEnd: 1080,
      businessDays: [1, 3, 5],
    });
  });

  it("rejects an unknown time zone", () => {
    const result = businessScheduleSchema.safeParse({
      timezone: "Mars/Olympus_Mons",
      businessHoursStart: "09:00",
      businessHoursEnd: "17:00",
      businessDays: ["1"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects a closing time before the opening time", () => {
    const result = businessScheduleSchema.safeParse({
      timezone: "UTC",
      businessHoursStart: "17:00",
      businessHoursEnd: "09:00",
      businessDays: ["1"],
    });
    expect(result.success).toBe(false);
  });

  it("requires at least one business day", () => {
    const result = businessScheduleSchema.safeParse({
      timezone: "UTC",
      businessHoursStart: "09:00",
      businessHoursEnd: "17:00",
      businessDays: [],
    });
    expect(result.success).toBe(false);
  });
});
