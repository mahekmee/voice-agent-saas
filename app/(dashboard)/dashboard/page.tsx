import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/db";
import { resolveCallbackAction } from "@/app/actions/call.actions";
import { CallRowLink, callerLabel } from "@/components/dashboard/call-row";
import { OnboardingChecklist } from "@/components/dashboard/onboarding-checklist";
import { formatLongDate, formatPhone, formatTime, initials, partOfDay } from "@/lib/format";
import { minutesToTimeString } from "@/lib/timezone";
import { requireCurrentContext } from "@/server/auth/current-user";
import { getOnboardingStatus } from "@/server/services/onboarding.service";
import { getTodayOverview } from "@/server/services/overview.service";

export const metadata: Metadata = {
  title: "Today",
};

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function weekdayOf(dateOnly: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(`${dateOnly}T12:00:00Z`));
}

function to12h(minutes: number): string {
  const [h, m] = minutesToTimeString(minutes).split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 || 12;
  return m ? `${hour}:${String(m).padStart(2, "0")} ${suffix}` : `${hour} ${suffix}`;
}

function daysLabel(days: number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  const contiguous = sorted.every((day, index) => index === 0 || day === sorted[index - 1] + 1);
  if (contiguous && sorted.length > 2) return `${DAY_NAMES[sorted[0] - 1]}–${DAY_NAMES[sorted.at(-1)! - 1]}`;
  return sorted.map((day) => DAY_NAMES[day - 1]).join(", ");
}

export default async function TodayPage() {
  const { user, organizationId } = await requireCurrentContext();
  const [overview, onboarding] = await Promise.all([
    getTodayOverview(db, { organizationId, userId: user.id }),
    getOnboardingStatus(db, { organizationId, userId: user.id }),
  ]);
  const { schedule, stats, now } = overview;
  const tz = schedule.timezone;
  const firstName = user.name.split(/\s+/)[0] || user.name;
  const missed = overview.calls.filter((row) => row.kind === "missed").length;

  const headline =
    overview.calls.length === 0
      ? "No calls yet today."
      : missed === 0
        ? "Every call today was answered."
        : `${stats.answered} answered, ${missed} didn't connect.`;

  const weekMax = Math.max(1, ...overview.week.map((day) => day.total));
  const usagePercent = overview.usage.limitMinutes
    ? Math.min(100, Math.round((overview.usage.usedMinutes / overview.usage.limitMinutes) * 100))
    : 100;

  return (
    <div className="flex flex-col gap-6">
      {!onboarding.isComplete && <OnboardingChecklist status={onboarding} />}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{formatLongDate(now, tz)}</p>
          <h1 className="mt-1.5 font-display text-[28px] font-semibold leading-tight tracking-tight text-foreground sm:text-[34px]">
            Good {partOfDay(now, tz)}, {firstName}. {headline}
          </h1>
        </div>
        {overview.agent && (
          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[13px] ${
              overview.agent.live ? "bg-accent-soft text-accent-ink" : "bg-chip text-chip-fg"
            }`}
          >
            <span aria-hidden className={`h-2 w-2 rounded-full ${overview.agent.live ? "bg-live" : "bg-muted"}`} />
            {overview.agent.live ? "Agent live · answering 24/7" : "Agent not live yet"}
          </span>
        )}
      </div>

      <section aria-label="Today at a glance" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
          <p className="text-[13px] text-muted">Calls answered</p>
          <p className="mt-1 font-display text-4xl font-semibold text-foreground">{stats.answered}</p>
          <p className="mt-1 text-[13px] text-muted">
            {stats.answeredOutOfHours > 0
              ? `${stats.answeredOutOfHours} outside your hours`
              : "today so far"}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
          <p className="text-[13px] text-muted">Jobs booked</p>
          <p className="mt-1 font-display text-4xl font-semibold text-accent-ink">{stats.booked}</p>
          <p className="mt-1 text-[13px] text-muted">in your calendar</p>
        </div>
        <div
          className={`rounded-2xl border p-4 sm:p-5 ${
            stats.needsYou > 0 ? "border-warn-border bg-warn-bg" : "border-border bg-surface"
          }`}
        >
          <p className={`text-[13px] ${stats.needsYou > 0 ? "text-warn-fg" : "text-muted"}`}>Needs you</p>
          <p className={`mt-1 font-display text-4xl font-semibold ${stats.needsYou > 0 ? "text-warn-fg" : "text-foreground"}`}>
            {stats.needsYou}
          </p>
          <p className={`mt-1 text-[13px] ${stats.needsYou > 0 ? "text-warn-fg" : "text-muted"}`}>
            {stats.needsYou > 0 ? "callbacks waiting" : "nothing waiting"}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
          <p className="text-[13px] text-muted">Minutes this month</p>
          <p className="mt-1 font-display text-4xl font-semibold text-foreground">
            {overview.usage.usedMinutes}
            <span className="ml-1 text-base font-medium text-muted">of {overview.usage.limitMinutes}</span>
          </p>
          <div
            className="mt-3 h-2 rounded-full bg-chip"
            role="progressbar"
            aria-label="Monthly minutes used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={usagePercent}
          >
            <div
              className={`h-2 rounded-full ${overview.usage.limitReached ? "bg-danger" : "bg-accent"}`}
              style={{ width: `${usagePercent}%` }}
            />
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-5">
          {overview.needsYou.length > 0 && (
            <section aria-labelledby="needs-you" className="rounded-2xl border border-warn-border bg-warn-bg p-4 sm:p-5">
              <h2 id="needs-you" className="text-[15px] font-bold text-warn-fg">Needs you</h2>
              <ul className="mt-3 flex flex-col gap-2.5">
                {overview.needsYou.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-surface p-3.5 sm:gap-4">
                    <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-warn-bg text-sm font-bold text-warn-fg">
                      {initials(row.callerName) === "#" ? "?" : initials(row.callerName)}
                    </span>
                    <div className="min-w-0 flex-[1_1_240px]">
                      <p className="font-semibold text-foreground [overflow-wrap:anywhere]">
                        {callerLabel(row)}: {row.callbackReason ?? row.headline}
                      </p>
                      <p className="mt-0.5 text-sm text-muted">
                        Called {formatTime(row.startedAt, tz)} · {formatPhone(row.callerNumber)} ·{" "}
                        <Link href={`/calls/${row.id}`} className="font-medium text-accent hover:underline">
                          see call
                        </Link>
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <a
                        href={`tel:${row.callerNumber}`}
                        className="inline-flex min-h-11 items-center rounded-full bg-foreground px-4 text-sm font-semibold text-background"
                      >
                        Call back
                      </a>
                      <form action={resolveCallbackAction}>
                        <input type="hidden" name="callId" value={row.id} />
                        <button
                          type="submit"
                          className="min-h-11 rounded-full border border-border bg-surface px-4 text-sm text-foreground hover:bg-foreground/[0.04]"
                        >
                          Mark done
                        </button>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="today-calls" className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 id="today-calls" className="text-[15px] font-bold text-foreground">Today&apos;s calls</h2>
              <Link href="/calls" className="text-sm font-semibold text-accent hover:underline">All calls</Link>
            </div>
            {overview.calls.length === 0 ? (
              <p className="mt-3 text-sm text-muted">
                {overview.agent?.number
                  ? `When someone calls ${formatPhone(overview.agent.number)}, the call and what happened will show up here.`
                  : "Once your number is connected, every call and what happened will show up here."}
              </p>
            ) : (
              <div className="mt-1 divide-y divide-border">
                {overview.calls.map((row) => (
                  <CallRowLink key={row.id} row={row} timezone={tz} />
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-5">
          <section aria-labelledby="coming-up" className="rounded-2xl border border-border bg-surface p-5">
            <h2 id="coming-up" className="text-[15px] font-bold text-foreground">Coming up</h2>
            {overview.upcoming.length === 0 ? (
              <p className="mt-2 text-sm text-muted">No upcoming bookings.</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-3">
                {overview.upcoming.map((booking, index) => {
                  const day = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(booking.scheduledAt).toUpperCase();
                  const date = new Intl.DateTimeFormat("en-US", { timeZone: tz, day: "numeric" }).format(booking.scheduledAt);
                  return (
                    <li key={booking.id} className="flex gap-3">
                      <span
                        className={`w-12 shrink-0 rounded-[10px] py-1.5 text-center ${index === 0 ? "bg-accent-soft text-accent-ink" : "bg-chip text-chip-fg"}`}
                      >
                        <span className="block text-[11px] font-semibold">{day}</span>
                        <span className="block font-display text-lg font-semibold leading-tight">{date}</span>
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-foreground">
                          {formatTime(booking.scheduledAt, tz)} · {booking.customerName}
                        </span>
                        {booking.notes && <span className="mt-0.5 block text-[13px] text-muted">{booking.notes}</span>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="this-week" className="rounded-2xl border border-border bg-surface p-5">
            <h2 id="this-week" className="text-[15px] font-bold text-foreground">This week</h2>
            <p className="mt-1 text-[13px] text-muted">Calls per day · darker = outside your hours</p>
            <div
              role="img"
              aria-label={`Calls over the last 7 days: ${overview.week.map((d) => `${weekdayOf(d.date)} ${d.total}`).join(", ")}`}
              className="mt-4 grid h-28 grid-cols-7 items-end gap-2"
            >
              {overview.week.map((day) => (
                <div key={day.date} className="flex h-full flex-col justify-end">
                  {day.total - day.outOfHours > 0 && (
                    <div
                      className="rounded-t-md bg-accent/35"
                      style={{ height: `${((day.total - day.outOfHours) / weekMax) * 100}%` }}
                    />
                  )}
                  {day.outOfHours > 0 && (
                    <div
                      className={`bg-accent ${day.total === day.outOfHours ? "rounded-t-md" : ""}`}
                      style={{ height: `${(day.outOfHours / weekMax) * 100}%` }}
                    />
                  )}
                  {day.total === 0 && <div className="h-0.5 rounded bg-chip" />}
                </div>
              ))}
            </div>
            <div aria-hidden className="mt-1.5 grid grid-cols-7 gap-2 text-center text-[11px] text-muted">
              {overview.week.map((day) => (
                <span key={day.date}>{weekdayOf(day.date)}</span>
              ))}
            </div>
            <p className="mt-3 text-sm text-foreground">
              {overview.weekOutOfHours > 0 ? (
                <>
                  <b>{overview.weekOutOfHours} call{overview.weekOutOfHours === 1 ? "" : "s"}</b> came in outside your
                  hours this week. Without SageLine they would have gone to voicemail.
                </>
              ) : (
                "Calls outside your hours will be highlighted here."
              )}
            </p>
          </section>

          {overview.agent && (
            <section aria-labelledby="your-agent" className="rounded-2xl bg-[#13201f] p-5 text-[#f6f5f1] dark:border dark:border-border dark:bg-surface dark:text-foreground">
              <h2 id="your-agent" className="text-[15px] font-bold">{overview.agent.name}</h2>
              <p className="mt-1.5 text-sm opacity-80">
                {overview.agent.number ? `Answers ${formatPhone(overview.agent.number)} · ` : ""}
                books {daysLabel(schedule.businessDays)} {to12h(schedule.businessHoursStartMinutes)}–
                {to12h(schedule.businessHoursEndMinutes)}
                {overview.agent.transferNumber ? " · sends emergencies to your phone" : ""}
              </p>
              <Link href="/agents" className="mt-3 inline-block text-sm font-semibold text-[#5eead4] hover:underline dark:text-accent">
                Change what it says →
              </Link>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
