// Attio-style record activity timeline. Server-renderable (no client state):
// each row is actor + summary + relative time, with a verb-colored dot. A
// synthetic "Created" anchor is appended from the record's created_at so the
// feed is never empty — even for records that predate event logging.

import type { RecordEvent, RecordType } from "@/actions/events";
import { formatRelative } from "@/lib/format";

const VERB_COLOR: Record<string, string> = {
  created: "var(--color-accent)",
  updated: "var(--color-muted)",
  linked: "var(--color-income)",
  unlinked: "var(--color-expense)",
  deleted: "var(--color-expense)",
  synced: "var(--color-entity-b)",
  sent: "var(--color-accent)",
  paid: "var(--color-income)",
};

export function ActivityFeed({
  events,
  recordType,
  createdAt,
}: {
  events: RecordEvent[];
  recordType: RecordType;
  createdAt: string;
}) {
  const hasCreated = events.some((e) => e.verb === "created");

  const rows = events.map((e) => ({
    key: e.id,
    actor: e.actor,
    detail: e.detail ?? e.verb,
    color: VERB_COLOR[e.verb] ?? "var(--color-faint)",
    at: e.created_at,
  }));

  if (!hasCreated) {
    rows.push({
      key: "synthetic-created",
      actor: "System",
      detail: recordType === "property" ? "Created property" : "Created reservation",
      color: VERB_COLOR.created,
      at: createdAt,
    });
  }

  if (rows.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-line py-12 text-center text-[13px] text-muted">
        No activity yet.
      </p>
    );
  }

  return (
    <ol className="relative">
      {/* connecting spine */}
      <span
        aria-hidden
        className="absolute bottom-3 left-[3px] top-3 w-px bg-line"
      />
      {rows.map((r) => (
        <li key={r.key} className="relative flex items-start gap-3 py-2 pl-5">
          <span
            aria-hidden
            className="absolute left-0 top-[11px] h-[7px] w-[7px] rounded-full ring-2 ring-app"
            style={{ backgroundColor: r.color }}
          />
          <div className="min-w-0 flex-1 text-[13px] leading-relaxed">
            <span className="font-medium text-ink">{r.actor}</span>{" "}
            <span className="text-muted">{r.detail}</span>
          </div>
          <time className="shrink-0 pt-px text-[12px] tabular-nums text-muted">
            {formatRelative(r.at)}
          </time>
        </li>
      ))}
    </ol>
  );
}
