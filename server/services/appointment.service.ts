import { and, eq, gte, lt } from "drizzle-orm";
import type { Database } from "@/db";
import { appointments, organizations } from "@/db/schema";
import type { Appointment } from "@/db/schema";
import {
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  getGoogleCalendarBusyIntervals,
} from "@/server/integrations/google/calendar";
import {
  DEFAULT_TIMEZONE,
  getLocalParts,
  isoWeekdayOfDate,
  isValidTimeZone,
  localDateOnly,
  zonedTimeToUtc,
} from "@/lib/timezone";

const SLOT_MINUTES = 30;

/**
 * A workspace's bookable schedule. Hours are LOCAL minutes from midnight
 * in `timezone`; `businessDays` are ISO weekdays (1 = Mon ... 7 = Sun).
 */
export interface BusinessSchedule {
  timezone: string;
  businessHoursStartMinutes: number;
  businessHoursEndMinutes: number;
  businessDays: number[];
}

export async function getBusinessSchedule(
  db: Database,
  organizationId: string,
): Promise<BusinessSchedule> {
  const [org] = await db
    .select({
      timezone: organizations.timezone,
      businessHoursStartMinutes: organizations.businessHoursStartMinutes,
      businessHoursEndMinutes: organizations.businessHoursEndMinutes,
      businessDays: organizations.businessDays,
    })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);

  if (!org) {
    throw new Error("Organization not found for business schedule.");
  }

  return {
    ...org,
    // A bad value should never reach the database (it is validated on
    // save), but if one does, fail towards a sane default rather than
    // throwing mid-call.
    timezone: isValidTimeZone(org.timezone) ? org.timezone : DEFAULT_TIMEZONE,
  };
}

/** The local-day window [start, end) of a calendar date, as UTC instants. */
function localDayBounds(dateOnly: string, timezone: string): { start: Date; end: Date } {
  const start = zonedTimeToUtc(dateOnly, 0, timezone);
  // 24 local hours later may not be the next local midnight on a DST
  // transition day, so compute the next day's midnight explicitly.
  const [y, m, d] = dateOnly.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  return { start, end: zonedTimeToUtc(next, 0, timezone) };
}

function candidateSlots(
  dateOnly: string,
  durationMinutes: number,
  schedule: BusinessSchedule,
): Date[] {
  if (!schedule.businessDays.includes(isoWeekdayOfDate(dateOnly))) {
    return [];
  }
  const slots: Date[] = [];
  const lastPossibleStart = schedule.businessHoursEndMinutes - durationMinutes;
  for (
    let minutes = schedule.businessHoursStartMinutes;
    minutes <= lastPossibleStart;
    minutes += SLOT_MINUTES
  ) {
    slots.push(zonedTimeToUtc(dateOnly, minutes, schedule.timezone));
  }
  return slots;
}

async function appointmentsInWindow(
  db: Database,
  params: { organizationId: string; start: Date; end: Date },
): Promise<Appointment[]> {
  return db
    .select()
    .from(appointments)
    .where(
      and(
        eq(appointments.organizationId, params.organizationId),
        eq(appointments.status, "scheduled"),
        gte(appointments.scheduledAt, params.start),
        lt(appointments.scheduledAt, params.end),
      ),
    );
}

function slotsOverlap(
  aStart: Date,
  aDurationMinutes: number,
  bStart: Date,
  bDurationMinutes: number,
): boolean {
  const aEnd = aStart.getTime() + aDurationMinutes * 60_000;
  const bEnd = bStart.getTime() + bDurationMinutes * 60_000;
  return aStart.getTime() < bEnd && bStart.getTime() < aEnd;
}

/**
 * Is `start` (lasting `durationMinutes`) entirely inside the workspace's
 * business hours on a business day, in its local time?
 */
export function isWithinBusinessHours(
  start: Date,
  durationMinutes: number,
  schedule: BusinessSchedule,
): boolean {
  const local = getLocalParts(start, schedule.timezone);
  if (!schedule.businessDays.includes(local.isoWeekday)) return false;
  const startMinutes = local.hour * 60 + local.minute;
  return (
    startMinutes >= schedule.businessHoursStartMinutes
    && startMinutes + durationMinutes <= schedule.businessHoursEndMinutes
  );
}

export interface AvailableSlotsResult {
  schedule: BusinessSchedule;
  /** The local calendar date being checked. */
  date: string;
  /** Today's local calendar date in the workspace's time zone. */
  today: string;
  slots: Date[];
}

export async function getAvailableSlots(
  db: Database,
  params: {
    organizationId: string;
    /** Local "YYYY-MM-DD"; defaults to today in the workspace time zone. */
    dateOnly?: string;
    durationMinutes: number;
    now?: Date;
  },
): Promise<AvailableSlotsResult> {
  const now = params.now ?? new Date();
  const schedule = await getBusinessSchedule(db, params.organizationId);
  const today = localDateOnly(now, schedule.timezone);
  const date = params.dateOnly ?? today;
  const { start, end } = localDayBounds(date, schedule.timezone);

  const candidates = candidateSlots(date, params.durationMinutes, schedule).filter(
    (slot) => slot.getTime() > now.getTime(),
  );
  if (candidates.length === 0) {
    return { schedule, date, today, slots: [] };
  }

  const [booked, calendarBusy] = await Promise.all([
    appointmentsInWindow(db, { organizationId: params.organizationId, start, end }),
    getGoogleCalendarBusyIntervals(db, {
      organizationId: params.organizationId,
      timeMin: start,
      timeMax: end,
    }),
  ]);

  const slots = candidates.filter((slot) => {
    const overlapsLocalAppointment = booked.some((appointment) =>
      slotsOverlap(slot, params.durationMinutes, appointment.scheduledAt, appointment.durationMinutes),
    );
    const overlapsCalendarEvent = calendarBusy.some((busy) =>
      slot.getTime() < busy.end.getTime()
      && busy.start.getTime() < slot.getTime() + params.durationMinutes * 60_000,
    );
    return !overlapsLocalAppointment && !overlapsCalendarEvent;
  });

  return { schedule, date, today, slots };
}

export interface BookAppointmentParams {
  organizationId: string;
  agentId: string;
  callId: string;
  customerId: string;
  scheduledAt: Date;
  durationMinutes: number;
  notes?: string;
  now?: Date;
}

export type BookAppointmentFailureReason =
  | "slot_unavailable"
  | "in_the_past"
  | "outside_business_hours";

export type BookAppointmentResult =
  | { booked: true; appointment: Appointment; schedule: BusinessSchedule }
  | { booked: false; reason: BookAppointmentFailureReason; schedule: BusinessSchedule };

export async function bookAppointment(
  db: Database,
  params: BookAppointmentParams,
): Promise<BookAppointmentResult> {
  const now = params.now ?? new Date();
  const schedule = await getBusinessSchedule(db, params.organizationId);

  if (params.scheduledAt.getTime() <= now.getTime()) {
    return { booked: false, reason: "in_the_past", schedule };
  }
  if (!isWithinBusinessHours(params.scheduledAt, params.durationMinutes, schedule)) {
    return { booked: false, reason: "outside_business_hours", schedule };
  }

  const dateOnly = localDateOnly(params.scheduledAt, schedule.timezone);
  const { start, end } = localDayBounds(dateOnly, schedule.timezone);
  const booked = await appointmentsInWindow(db, {
    organizationId: params.organizationId,
    start,
    end,
  });

  const conflict = booked.some((appointment) =>
    slotsOverlap(
      params.scheduledAt,
      params.durationMinutes,
      appointment.scheduledAt,
      appointment.durationMinutes,
    ),
  );
  const calendarBusy = conflict
    ? []
    : await getGoogleCalendarBusyIntervals(db, {
        organizationId: params.organizationId,
        timeMin: start,
        timeMax: end,
      });
  const conflictsWithCalendar = calendarBusy.some((busy) =>
    params.scheduledAt.getTime() < busy.end.getTime()
    && busy.start.getTime() < params.scheduledAt.getTime() + params.durationMinutes * 60_000,
  );
  if (conflict || conflictsWithCalendar) {
    return { booked: false, reason: "slot_unavailable", schedule };
  }

  const googleEventId = await createGoogleCalendarEvent(db, {
    organizationId: params.organizationId,
    start: params.scheduledAt,
    durationMinutes: params.durationMinutes,
    description: params.notes,
  });

  try {
    const [appointment] = await db
      .insert(appointments)
      .values({
        organizationId: params.organizationId,
        customerId: params.customerId,
        agentId: params.agentId,
        callId: params.callId,
        scheduledAt: params.scheduledAt,
        durationMinutes: params.durationMinutes,
        googleEventId,
        notes: params.notes,
      })
      .returning();

    return { booked: true, appointment, schedule };
  } catch (error) {
    try {
      await deleteGoogleCalendarEvent(db, {
        organizationId: params.organizationId,
        eventId: googleEventId,
      });
    } catch (cleanupError) {
      console.error("[calendar] failed to remove Google event after local booking failed", cleanupError);
    }
    throw error;
  }
}
