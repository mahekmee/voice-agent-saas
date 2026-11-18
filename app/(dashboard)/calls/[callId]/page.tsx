import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { resolveCallbackAction } from "@/app/actions/call.actions";
import { KindBadge, callerLabel } from "@/components/dashboard/call-row";
import { cn } from "@/lib/cn";
import { formatDurationLong, formatPhone, formatTime, initials } from "@/lib/format";
import { localDateOnly } from "@/lib/timezone";
import { requireCurrentContext } from "@/server/auth/current-user";
import { NotFoundError } from "@/server/errors";
import { getCallStory, type ActivityTone } from "@/server/services/overview.service";

export const metadata: Metadata = {
  title: "Call",
};

const TONE: Record<ActivityTone, string> = {
  good: "border-accent/40 bg-accent-soft text-accent-ink",
  warn: "border-warn-border bg-warn-bg text-warn-fg",
  neutral: "border-border text-muted",
};

const DOT: Record<ActivityTone, string> = {
  good: "bg-accent",
  warn: "bg-warn-fg",
  neutral: "bg-muted",
};

export default async function CallDetailPage({ params }: PageProps<"/calls/[callId]">) {
  const { callId } = await params;
  const { user, organizationId } = await requireCurrentContext();

  let story;
  try {
    // organizationId comes from the session, not the URL: a call id from
    // another workspace 404s instead of leaking its transcript.
    story = await getCallStory(db, { organizationId, userId: user.id, callId });
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const { call, row, schedule, summary, timeline, activity } = story;
  const tz = schedule.timezone;
  const name = callerLabel(row);
  const firstName = row.callerName?.split(/\s+/)[0] ?? "caller";
  const started = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(call.startedAt);
  const facts = [
    row.callerName ? formatPhone(row.callerNumber) : null,
    row.isNewCaller === true ? "new customer" : row.isNewCaller === false ? "returning customer" : null,
    started,
    formatDurationLong(call.durationSeconds) || null,
    row.outOfHours ? "outside your hours" : null,
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/calls" className="w-fit text-sm font-semibold text-accent hover:underline">← All calls</Link>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <span aria-hidden className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-accent-soft font-display text-xl font-bold text-accent-ink">
            {initials(row.callerName) === "#" ? "?" : initials(row.callerName)}
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-[28px] font-semibold leading-tight tracking-tight text-foreground sm:text-[32px]">{name}</h1>
            <p className="mt-1 text-sm text-muted">{facts.join(" · ")}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`tel:${row.callerNumber}`} className="inline-flex min-h-11 items-center rounded-full bg-foreground px-5 text-sm font-semibold text-background">
            Call {row.callerName ? firstName : "back"}
          </a>
          <a href={`sms:${row.callerNumber}`} className="inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-5 text-sm text-foreground hover:bg-foreground/[0.04]">
            Send a text
          </a>
        </div>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-5">
          {row.kind === "booked" && row.bookingAt ? (
            <section aria-labelledby="outcome" className="flex flex-wrap items-center gap-4 rounded-2xl bg-accent p-5 text-accent-foreground sm:p-6">
              <span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18M9 15l2 2 4-4" /></svg>
              </span>
              <div className="min-w-0 flex-[1_1_260px]">
                <h2 id="outcome" className="text-xs font-semibold uppercase tracking-[0.08em] opacity-80">Job booked</h2>
                <p className="mt-1 font-display text-2xl font-semibold">
                  {new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long", month: "short", day: "numeric" }).format(row.bookingAt)} · {formatTime(row.bookingAt, tz)}
                </p>
              </div>
              <a
                href={`https://calendar.google.com/calendar/r/day/${localDateOnly(row.bookingAt, tz).replace(/-/g, "/")}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center rounded-full bg-white px-4 text-sm font-semibold text-[#0b5a54]"
              >
                Open Google Calendar
              </a>
            </section>
          ) : row.callbackOpen ? (
            <section aria-labelledby="outcome" className="flex flex-wrap items-center gap-4 rounded-2xl border border-warn-border bg-warn-bg p-5 sm:p-6">
              <div className="min-w-0 flex-[1_1_260px]">
                <h2 id="outcome" className="text-xs font-semibold uppercase tracking-[0.08em] text-warn-fg">Call back requested</h2>
                <p className="mt-1 font-display text-xl font-semibold text-foreground [overflow-wrap:anywhere]">{row.callbackReason}</p>
              </div>
              <form action={resolveCallbackAction}>
                <input type="hidden" name="callId" value={call.id} />
                <button type="submit" className="min-h-11 rounded-full border border-border bg-surface px-4 text-sm text-foreground hover:bg-foreground/[0.04]">
                  Mark done
                </button>
              </form>
            </section>
          ) : (
            <section aria-labelledby="outcome" className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface p-5">
              <h2 id="outcome" className="sr-only">Outcome</h2>
              <KindBadge kind={row.kind} />
              <p className="min-w-0 flex-1 text-foreground [overflow-wrap:anywhere]">{row.headline}</p>
            </section>
          )}

          {summary && (
            <section aria-labelledby="what-happened" className="rounded-2xl border border-border bg-surface p-5">
              <h2 id="what-happened" className="text-[15px] font-bold text-foreground">What happened</h2>
              <p className="mt-2 leading-relaxed text-foreground/90">{summary}</p>
            </section>
          )}

          {call.handoffs.map((handoff) => (
            <section key={handoff.id} aria-label="Transfer to a person" className="rounded-2xl border border-info-bg bg-info-bg p-5">
              <h2 className="text-[15px] font-bold text-info-fg">Put through to {formatPhone(handoff.destinationNumber)}</h2>
              <p className="mt-2 text-sm text-foreground">{handoff.summary}</p>
              <p className="mt-2 text-[13px] text-muted">
                {handoff.reason ? `Reason: ${handoff.reason} · ` : ""}
                {handoff.status === "completed" || handoff.status === "connected" ? "Connected" : handoff.status === "no_answer" ? "Not answered" : handoff.status === "failed" ? "Could not connect" : "Connecting"}
              </p>
            </section>
          ))}

          <section aria-labelledby="conversation" className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
            <h2 id="conversation" className="text-[15px] font-bold text-foreground">Conversation</h2>
            {timeline.length === 0 ? (
              <p className="mt-2 text-sm text-muted">No transcript was recorded for this call.</p>
            ) : (
              <ol className="mt-4 flex flex-col gap-3">
                {timeline.map((item) =>
                  item.type === "activity" ? (
                    <li key={item.id} className="self-center">
                      <span className={cn("inline-flex items-center gap-2 rounded-full border border-dashed px-3 py-1.5 text-[13px]", TONE[item.tone])}>
                        <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", DOT[item.tone])} />
                        {item.text}
                      </span>
                    </li>
                  ) : (
                    <li
                      key={item.id}
                      className={cn("flex max-w-[85%] gap-2.5 sm:max-w-[78%]", item.speaker === "caller" && "flex-row-reverse self-end")}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                          item.speaker === "agent" ? "bg-accent text-accent-foreground" : "bg-chip text-chip-fg",
                        )}
                      >
                        {item.speaker === "agent" ? "AI" : initials(row.callerName) === "#" ? "?" : initials(row.callerName)}
                      </span>
                      <div
                        className={cn(
                          "rounded-2xl px-3.5 py-2.5",
                          item.speaker === "agent" ? "rounded-tl-sm bg-accent-soft" : "rounded-tr-sm bg-chip",
                        )}
                      >
                        <p className="text-xs font-semibold text-muted">
                          {item.speaker === "agent" ? call.agentName : row.callerName ?? "Caller"} · {formatTime(item.at, tz)}
                        </p>
                        <p className="mt-0.5 text-[15px] text-foreground [overflow-wrap:anywhere]">{item.text}</p>
                      </div>
                    </li>
                  ),
                )}
              </ol>
            )}
          </section>
        </div>

        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-5">
          <section aria-labelledby="caller" className="rounded-2xl border border-border bg-surface p-5">
            <h2 id="caller" className="text-[15px] font-bold text-foreground">Caller</h2>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted">Name</dt>
              <dd className="text-foreground">{row.callerName ?? "Not given"}</dd>
              <dt className="text-muted">Phone</dt>
              <dd className="text-foreground">{formatPhone(row.callerNumber)}</dd>
              <dt className="text-muted">History</dt>
              <dd className="text-foreground">{row.isNewCaller === false ? "Returning customer" : row.isNewCaller ? "First call" : "Unknown"}</dd>
            </dl>
          </section>

          {activity.length > 0 && (
            <section aria-labelledby="agent-did" className="rounded-2xl border border-border bg-surface p-5">
              <h2 id="agent-did" className="text-[15px] font-bold text-foreground">What the agent did</h2>
              <ol className="mt-3 flex flex-col gap-2.5 text-sm text-foreground">
                {activity.map((entry, index) => (
                  <li key={index} className="flex gap-2.5">
                    <span aria-hidden className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", DOT[entry.tone])} />
                    {entry.text}
                  </li>
                ))}
              </ol>
            </section>
          )}

          <details className="rounded-2xl border border-border bg-surface px-5 py-4">
            <summary className="cursor-pointer text-sm font-semibold text-muted">Technical details</summary>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px] text-muted">
              <dt>Call ID</dt>
              <dd className="break-all font-mono">{call.id}</dd>
              <dt>Status</dt>
              <dd>{call.status.replace(/_/g, " ")}</dd>
              <dt>Ended</dt>
              <dd>{call.endedReason ?? "—"}</dd>
              <dt>Number</dt>
              <dd>{formatPhone(call.phoneNumberE164)} → {call.agentName}</dd>
            </dl>
          </details>
        </aside>
      </div>
    </div>
  );
}
