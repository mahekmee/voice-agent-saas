import type { Metadata } from "next";
import { db } from "@/db";
import { CallRowLink } from "@/components/dashboard/call-row";
import { formatDay } from "@/lib/format";
import { localDateOnly } from "@/lib/timezone";
import { requireCurrentContext } from "@/server/auth/current-user";
import { listCallRows, type CallRow } from "@/server/services/overview.service";

export const metadata: Metadata = {
  title: "Calls",
};

function groupByDay(rows: CallRow[], timezone: string, now: Date) {
  const today = localDateOnly(now, timezone);
  const yesterday = localDateOnly(new Date(now.getTime() - 24 * 60 * 60 * 1000), timezone);
  const groups: Array<{ key: string; label: string; rows: CallRow[] }> = [];
  for (const row of rows) {
    const key = localDateOnly(row.startedAt, timezone);
    let group = groups.at(-1);
    if (!group || group.key !== key) {
      const label = key === today ? "Today" : key === yesterday ? "Yesterday" : formatDay(row.startedAt, timezone);
      group = { key, label, rows: [] };
      groups.push(group);
    }
    group.rows.push(row);
  }
  return groups;
}

export default async function CallsPage() {
  const { user, organizationId } = await requireCurrentContext();
  const { rows, schedule } = await listCallRows(db, { organizationId, userId: user.id, limit: 200 });
  const groups = groupByDay(rows, schedule.timezone, new Date());

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-[28px] font-semibold tracking-tight text-foreground">Calls</h1>
        <p className="text-sm text-muted">
          Every call your agent handled, newest first. Times are in your business time zone.
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-8 text-center">
          <p className="font-semibold text-foreground">No calls yet</p>
          <p className="mt-1 text-sm text-muted">
            When someone calls your SageLine number, the call, its transcript and what happened will show up here.
          </p>
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.key} aria-label={group.label} className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
            <h2 className="text-[15px] font-bold text-foreground">
              {group.label} <span className="font-normal text-muted">· {group.rows.length} call{group.rows.length === 1 ? "" : "s"}</span>
            </h2>
            <div className="mt-1 divide-y divide-border">
              {group.rows.map((row) => (
                <CallRowLink key={row.id} row={row} timezone={schedule.timezone} />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
