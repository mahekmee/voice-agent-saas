import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { Database } from "@/db";
import {
  agents,
  appointments,
  calls,
  callTranscripts,
  customers,
  phoneNumbers,
  toolExecutions,
} from "@/db/schema";
import type { Call } from "@/db/schema";
import { formatDayTime } from "@/lib/format";
import { localDateOnly, zonedTimeToUtc } from "@/lib/timezone";
import {
  getBusinessSchedule,
  isWithinBusinessHours,
  type BusinessSchedule,
} from "@/server/services/appointment.service";
import { getCallDetail, type CallDetail } from "@/server/services/call.service";
import { requireMembership } from "@/server/services/organization.service";
import { getMonthlyUsage, type MonthlyUsage } from "@/server/services/usage.service";

/**
 * Owner-facing views of calls: plain-language rows ("Maria Lopez, booked
 * Wed 8:00 AM") instead of raw statuses and ids. Everything here is read
 * only and scoped to one organization, after a membership check.
 */

export type CallKind =
  | "booked"
  | "callback"
  | "transferred"
  | "job"
  | "texted"
  | "answered"
  | "missed"
  | "live";

export interface CallRow {
  id: string;
  startedAt: Date;
  callerName: string | null;
  callerNumber: string;
  /** true = first time we've heard from them, false = returning, null = unknown. */
  isNewCaller: boolean | null;
  kind: CallKind;
  /** One sentence for the owner: the AI summary, or what happened. */
  headline: string;
  bookingAt: Date | null;
  durationSeconds: number | null;
  /** Started outside the business's own hours or open days. */
  outOfHours: boolean;
  callbackOpen: boolean;
  callbackReason: string | null;
}

const SUMMARY_SOURCE = "end-of-call-report.summary";

function counterpartNumber(call: Call): string {
  return call.campaignContactId ? call.toNumber : call.fromNumber;
}

function kindOf(call: Call): CallKind {
  if (call.status === "ringing" || call.status === "in_progress") return "live";
  if (call.callbackRequestedAt && !call.callbackResolvedAt) return "callback";
  switch (call.outcome) {
    case "appointment_booked":
      return "booked";
    case "callback_requested":
      return "callback";
    case "transferred_to_human":
      return "transferred";
    case "job_created":
      return "job";
    case "sms_sent":
      return "texted";
    default:
      break;
  }
  if (call.status === "failed" || call.status === "no_answer" || call.status === "voicemail") return "missed";
  return "answered";
}

function fallbackHeadline(call: Call, kind: CallKind, bookingAt: Date | null, timezone: string): string {
  switch (kind) {
    case "booked":
      return bookingAt ? `Booked ${formatDayTime(bookingAt, timezone)}.` : "Appointment booked.";
    case "callback":
      return call.callbackReason ?? "Asked you to call back.";
    case "transferred":
      return "Put through to you.";
    case "job":
      return "Job created.";
    case "texted":
      return "Sent a text.";
    case "missed":
      return call.endedReason === "monthly_minute_limit_reached"
        ? "Forwarded to you: monthly minutes used up."
        : "The call did not connect.";
    case "live":
      return "On the line now.";
    default:
      return "Answered.";
  }
}

/** Turns call records into owner-facing rows, with names, bookings and summaries. */
export async function buildCallRows(
  db: Database,
  params: { organizationId: string; schedule: BusinessSchedule; calls: Call[] },
): Promise<CallRow[]> {
  const { organizationId, schedule } = params;
  if (params.calls.length === 0) return [];
  const callIds = params.calls.map((call) => call.id);
  const numbers = [...new Set(params.calls.map(counterpartNumber))];

  const [customerRows, bookingRows, summaryRows] = await Promise.all([
    db
      .select({ phone: customers.phone, name: customers.name, createdAt: customers.createdAt })
      .from(customers)
      .where(and(eq(customers.organizationId, organizationId), inArray(customers.phone, numbers))),
    db
      .select({ callId: appointments.callId, scheduledAt: appointments.scheduledAt })
      .from(appointments)
      .where(and(eq(appointments.organizationId, organizationId), inArray(appointments.callId, callIds)))
      .orderBy(asc(appointments.scheduledAt)),
    db
      .select({ callId: callTranscripts.callId, content: callTranscripts.content })
      .from(callTranscripts)
      .where(
        and(
          inArray(callTranscripts.callId, callIds),
          eq(callTranscripts.role, "system"),
          sql`${callTranscripts.metadata}->>'source' = ${SUMMARY_SOURCE}`,
        ),
      ),
  ]);

  const customerByPhone = new Map(customerRows.map((row) => [row.phone, row]));
  const bookingByCall = new Map<string, Date>();
  for (const row of bookingRows) {
    if (row.callId && !bookingByCall.has(row.callId)) bookingByCall.set(row.callId, row.scheduledAt);
  }
  const summaryByCall = new Map(summaryRows.map((row) => [row.callId, row.content]));

  return params.calls.map((call) => {
    const number = counterpartNumber(call);
    const customer = customerByPhone.get(number);
    const kind = kindOf(call);
    const bookingAt = bookingByCall.get(call.id) ?? null;
    return {
      id: call.id,
      startedAt: call.startedAt,
      callerName: customer?.name ?? null,
      callerNumber: number,
      isNewCaller: customer ? customer.createdAt.getTime() >= call.startedAt.getTime() - 60_000 : null,
      kind,
      headline: summaryByCall.get(call.id) ?? fallbackHeadline(call, kind, bookingAt, schedule.timezone),
      bookingAt,
      durationSeconds: call.durationSeconds,
      outOfHours: !isWithinBusinessHours(call.startedAt, 0, schedule),
      callbackOpen: Boolean(call.callbackRequestedAt && !call.callbackResolvedAt),
      callbackReason: call.callbackReason,
    };
  });
}

function addDays(dateOnly: string, days: number): string {
  const [y, m, d] = dateOnly.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export interface TodayOverview {
  now: Date;
  schedule: BusinessSchedule;
  stats: { answered: number; answeredOutOfHours: number; booked: number; needsYou: number };
  needsYou: CallRow[];
  calls: CallRow[];
  upcoming: Array<{ id: string; scheduledAt: Date; customerName: string; notes: string | null }>;
  week: Array<{ date: string; total: number; outOfHours: number }>;
  weekOutOfHours: number;
  usage: MonthlyUsage;
  agent: { name: string; number: string | null; transferNumber: string | null; live: boolean } | null;
}

/** Everything the owner's "Today" screen shows, in the business's own time zone. */
export async function getTodayOverview(
  db: Database,
  params: { organizationId: string; userId: string; now?: Date },
): Promise<TodayOverview> {
  await requireMembership(db, params);
  const { organizationId } = params;
  const now = params.now ?? new Date();
  const schedule = await getBusinessSchedule(db, organizationId);
  const today = localDateOnly(now, schedule.timezone);
  const todayStart = zonedTimeToUtc(today, 0, schedule.timezone);
  const tomorrowStart = zonedTimeToUtc(addDays(today, 1), 0, schedule.timezone);
  const weekStartDate = addDays(today, -6);
  const weekStart = zonedTimeToUtc(weekStartDate, 0, schedule.timezone);

  const [weekCalls, openCallbacks, openCallbackCount, bookedToday, upcomingRows, agentRows, usage] =
    await Promise.all([
      db
        .select()
        .from(calls)
        .where(and(eq(calls.organizationId, organizationId), gte(calls.startedAt, weekStart), lt(calls.startedAt, tomorrowStart)))
        .orderBy(desc(calls.startedAt)),
      db
        .select()
        .from(calls)
        .where(and(eq(calls.organizationId, organizationId), isNotNull(calls.callbackRequestedAt), isNull(calls.callbackResolvedAt)))
        .orderBy(desc(calls.callbackRequestedAt))
        .limit(5),
      db
        .select({ value: sql<number>`count(*)::int` })
        .from(calls)
        .where(and(eq(calls.organizationId, organizationId), isNotNull(calls.callbackRequestedAt), isNull(calls.callbackResolvedAt))),
      db
        .select({ value: sql<number>`count(*)::int` })
        .from(appointments)
        .where(and(eq(appointments.organizationId, organizationId), gte(appointments.createdAt, todayStart), lt(appointments.createdAt, tomorrowStart))),
      db
        .select({ id: appointments.id, scheduledAt: appointments.scheduledAt, notes: appointments.notes, customerName: customers.name })
        .from(appointments)
        .innerJoin(customers, eq(appointments.customerId, customers.id))
        .where(and(eq(appointments.organizationId, organizationId), eq(appointments.status, "scheduled"), gte(appointments.scheduledAt, now)))
        .orderBy(asc(appointments.scheduledAt))
        .limit(4),
      db
        .select({ name: agents.name, status: agents.status, vapiAssistantId: agents.vapiAssistantId, transferNumber: agents.transferNumber, number: phoneNumbers.e164Number })
        .from(agents)
        .leftJoin(phoneNumbers, eq(phoneNumbers.agentId, agents.id))
        .where(eq(agents.organizationId, organizationId))
        .orderBy(asc(agents.createdAt))
        .limit(1),
      getMonthlyUsage(db, { organizationId, now }),
    ]);

  const todayCalls = weekCalls.filter((call) => call.startedAt.getTime() >= todayStart.getTime());
  const [todayRows, needsYou] = await Promise.all([
    buildCallRows(db, { organizationId, schedule, calls: todayCalls }),
    buildCallRows(db, { organizationId, schedule, calls: openCallbacks }),
  ]);

  const answered = todayRows.filter((row) => row.kind !== "missed" && row.kind !== "live");
  const week = Array.from({ length: 7 }, (_, index) => ({ date: addDays(weekStartDate, index), total: 0, outOfHours: 0 }));
  for (const call of weekCalls) {
    const day = week.find((entry) => entry.date === localDateOnly(call.startedAt, schedule.timezone));
    if (!day) continue;
    day.total += 1;
    if (!isWithinBusinessHours(call.startedAt, 0, schedule)) day.outOfHours += 1;
  }

  const agentRow = agentRows[0];
  return {
    now,
    schedule,
    stats: {
      answered: answered.length,
      answeredOutOfHours: answered.filter((row) => row.outOfHours).length,
      booked: bookedToday[0]?.value ?? 0,
      needsYou: openCallbackCount[0]?.value ?? 0,
    },
    needsYou,
    calls: todayRows,
    upcoming: upcomingRows,
    week,
    weekOutOfHours: week.reduce((sum, day) => sum + day.outOfHours, 0),
    usage,
    agent: agentRow
      ? {
          name: agentRow.name,
          number: agentRow.number,
          transferNumber: agentRow.transferNumber,
          live: Boolean(agentRow.vapiAssistantId && agentRow.number && agentRow.status !== "disabled"),
        }
      : null,
  };
}

/** The calls list: most recent first, as owner-facing rows. */
export async function listCallRows(
  db: Database,
  params: { organizationId: string; userId: string; limit?: number },
): Promise<{ rows: CallRow[]; schedule: BusinessSchedule }> {
  await requireMembership(db, params);
  const schedule = await getBusinessSchedule(db, params.organizationId);
  const recent = await db
    .select()
    .from(calls)
    .where(eq(calls.organizationId, params.organizationId))
    .orderBy(desc(calls.startedAt))
    .limit(params.limit ?? 100);
  return { rows: await buildCallRows(db, { organizationId: params.organizationId, schedule, calls: recent }), schedule };
}

export type ActivityTone = "good" | "warn" | "neutral";

export type CallStoryItem =
  | { type: "line"; id: string; at: Date; speaker: "agent" | "caller"; text: string }
  | { type: "activity"; id: string; at: Date; tone: ActivityTone; text: string };

export interface CallStory {
  call: CallDetail;
  row: CallRow;
  schedule: BusinessSchedule;
  summary: string | null;
  timeline: CallStoryItem[];
  activity: Array<{ tone: ActivityTone; text: string }>;
}

function describeTool(
  toolName: string,
  status: "success" | "failure",
  output: Record<string, unknown> | null,
  timezone: string,
): { tone: ActivityTone; text: string } | null {
  if (status === "failure") return { tone: "warn", text: `Could not ${toolName.replace(/_/g, " ")}` };
  const out = output ?? {};
  switch (toolName) {
    case "get_customer":
      return out.found ? { tone: "neutral", text: `Recognised returning caller ${String(out.name ?? "")}`.trim() } : { tone: "neutral", text: "Looked up the caller · new customer" };
    case "create_customer":
      return { tone: "neutral", text: "Saved the caller's details" };
    case "check_availability": {
      const slots = Array.isArray(out.availableSlots) ? out.availableSlots.length : 0;
      const date = typeof out.date === "string" ? out.date : null;
      const label = date ? new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`)) : "the day";
      return { tone: "neutral", text: `Checked your calendar · ${slots} open slot${slots === 1 ? "" : "s"} ${label}` };
    }
    case "book_appointment": {
      if (out.booked) {
        const at = typeof out.scheduledAt === "string" ? new Date(out.scheduledAt) : null;
        return { tone: "good", text: at ? `Booked ${formatDayTime(at, timezone)} in your calendar` : "Booked an appointment" };
      }
      const reasons: Record<string, string> = {
        outside_business_hours: "Declined a time outside your business hours",
        in_the_past: "Declined a time in the past",
        slot_unavailable: "Requested time was already taken",
      };
      return { tone: "warn", text: reasons[String(out.reason)] ?? "Could not book that time" };
    }
    case "create_job":
      return { tone: "good", text: "Created a job" };
    case "send_sms":
      return { tone: "good", text: "Texted the caller" };
    case "transfer_call":
      return { tone: "good", text: "Put the caller through to you" };
    case "request_callback":
      return { tone: "warn", text: `Asked you to call back: ${String(out.reason ?? "")}`.trim() };
    default:
      return null;
  }
}

/** The call detail page: the conversation with the agent's actions woven in. */
export async function getCallStory(
  db: Database,
  params: { organizationId: string; userId: string; callId: string },
): Promise<CallStory> {
  const call = await getCallDetail(db, params);
  const schedule = await getBusinessSchedule(db, params.organizationId);
  const [row] = await buildCallRows(db, { organizationId: params.organizationId, schedule, calls: [call] });
  const executions = await db
    .select()
    .from(toolExecutions)
    .where(and(eq(toolExecutions.callId, call.id), eq(toolExecutions.organizationId, params.organizationId)))
    .orderBy(asc(toolExecutions.createdAt));

  const summaryLine = call.transcripts.find(
    (line) => line.role === "system" && (line.metadata as Record<string, unknown> | null)?.source === SUMMARY_SOURCE,
  );

  const timeline: CallStoryItem[] = [];
  for (const line of call.transcripts) {
    if (line.role === "system") continue;
    timeline.push({ type: "line", id: line.id, at: line.timestamp, speaker: line.role === "assistant" ? "agent" : "caller", text: line.content });
  }
  const activity: Array<{ tone: ActivityTone; text: string }> = [];
  for (const execution of executions) {
    const described = describeTool(
      execution.toolName,
      execution.status,
      execution.output as Record<string, unknown> | null,
      schedule.timezone,
    );
    if (!described) continue;
    activity.push(described);
    timeline.push({ type: "activity", id: execution.id, at: execution.createdAt, ...described });
  }
  timeline.sort((a, b) => a.at.getTime() - b.at.getTime());

  return { call, row, schedule, summary: summaryLine?.content ?? null, timeline, activity };
}
