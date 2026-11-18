import Link from "next/link";
import { cn } from "@/lib/cn";
import { formatDuration, formatPhone, formatTime } from "@/lib/format";
import type { CallKind, CallRow } from "@/server/services/overview.service";

const KIND: Record<CallKind, { label: string; className: string }> = {
  booked: { label: "Booked", className: "bg-accent-soft text-accent-ink" },
  callback: { label: "Call back", className: "bg-warn-bg text-warn-fg" },
  transferred: { label: "Transferred", className: "bg-info-bg text-info-fg" },
  job: { label: "Job created", className: "bg-accent-soft text-accent-ink" },
  texted: { label: "Texted", className: "bg-chip text-chip-fg" },
  answered: { label: "Answered", className: "bg-chip text-chip-fg" },
  missed: { label: "Didn't connect", className: "bg-chip text-chip-fg" },
  live: { label: "On the line", className: "bg-accent-soft text-accent-ink" },
};

export function KindBadge({ kind, className }: { kind: CallKind; className?: string }) {
  const { label, className: tone } = KIND[kind];
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold", tone, className)}>
      {label}
    </span>
  );
}

export function callerLabel(row: Pick<CallRow, "callerName" | "callerNumber">): string {
  return row.callerName ?? formatPhone(row.callerNumber);
}

function callerNote(row: CallRow): string | null {
  if (row.outOfHours) return "outside your hours";
  if (row.isNewCaller === true) return "new customer";
  if (row.isNewCaller === false) return "returning";
  return null;
}

/** One call as a sentence the owner can scan: time, who, what happened, outcome. */
export function CallRowLink({ row, timezone, timeLabel }: { row: CallRow; timezone: string; timeLabel?: string }) {
  const note = callerNote(row);
  return (
    <Link
      href={`/calls/${row.id}`}
      className="group flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-2 py-3.5 transition-colors hover:bg-foreground/[0.03] sm:flex-nowrap"
    >
      <span className="w-16 shrink-0 text-[13px] tabular-nums text-muted">
        {timeLabel ?? formatTime(row.startedAt, timezone)}
      </span>
      <span className="min-w-0 flex-1 basis-56">
        <span className="block font-semibold text-foreground">
          {callerLabel(row)}
          {note && <span className="font-normal text-muted"> · {note}</span>}
        </span>
        <span className="mt-0.5 block text-sm text-muted [overflow-wrap:anywhere]">{row.headline}</span>
      </span>
      <KindBadge kind={row.kind} />
      <span className="hidden w-12 shrink-0 text-right text-[13px] tabular-nums text-muted sm:block">
        {formatDuration(row.durationSeconds)}
      </span>
    </Link>
  );
}
