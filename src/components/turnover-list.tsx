"use client";

import { useState } from "react";
import Link from "next/link";
import { updateTurnover, type TurnoverWithContext } from "@/actions/turnovers";
import type { Turnover, TurnoverStatus } from "@/lib/types";
import { FieldRow, TextField, DateField } from "@/components/record-view";
import { Badge, type BadgeTone } from "@/components/status";
import { formatDate } from "@/lib/format";

export const TURNOVER_STATUS_META: Record<
  TurnoverStatus,
  { label: string; tone: BadgeTone }
> = {
  needed: { label: "Needs scheduling", tone: "warm" },
  scheduled: { label: "Scheduled", tone: "info" },
  done: { label: "Done", tone: "success" },
  skipped: { label: "Skipped", tone: "neutral" },
};

type Patch = Partial<
  Pick<Turnover, "status" | "scheduled_at" | "cleaner_name" | "cleaner_phone">
>;

function urgencyLine(t: TurnoverWithContext): string {
  if (t.gap_nights == null) return "No upcoming booking for this unit yet";
  if (t.gap_nights <= 0) {
    return t.next_guest_name
      ? `Same-day turn — ${t.next_guest_name} arrives today`
      : "Same-day turn — next guest arrives today";
  }
  const guest = t.next_guest_name ?? "the next guest";
  return `${t.gap_nights} ${t.gap_nights === 1 ? "night" : "nights"} until ${guest} arrives`;
}

export function TurnoverList({ items }: { items: TurnoverWithContext[] }) {
  const [rows, setRows] = useState(items);
  const [saving, setSaving] = useState<Record<string, keyof Turnover | null>>(
    {},
  );

  async function patch(
    t: TurnoverWithContext,
    partial: Patch,
    savingKey: keyof Turnover,
  ) {
    setSaving((s) => ({ ...s, [t.id]: savingKey }));
    const prevRows = rows;
    setRows((rs) => rs.map((r) => (r.id === t.id ? { ...r, ...partial } : r)));
    try {
      await updateTurnover(t.id, partial);
    } catch {
      setRows(prevRows);
    } finally {
      setSaving((s) => ({ ...s, [t.id]: null }));
    }
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-line py-16 text-center text-[13px] text-faint">
        No turnovers need attention right now.
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-3">
      {rows.map((t) => {
        const meta = TURNOVER_STATUS_META[t.status];
        const busy = saving[t.id];
        return (
          <li key={t.id} className="card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Link
                    href={`/properties/${t.property_id}`}
                    className="truncate text-[14px] font-medium text-ink hover:text-accent"
                  >
                    {t.property_name}
                  </Link>
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                </div>
                <p className="mt-0.5 text-[12px] text-faint">
                  {t.guest_name ?? "Guest"} checked out {formatDate(t.check_out)}
                  {" · "}
                  {urgencyLine(t)}
                </p>
              </div>
              {t.status !== "done" && t.status !== "skipped" && (
                <div className="flex shrink-0 gap-2">
                  <button
                    onClick={() =>
                      patch(
                        t,
                        { status: t.status === "needed" ? "scheduled" : "done" },
                        "status",
                      )
                    }
                    disabled={!!busy}
                    className="btn btn-accent"
                  >
                    {t.status === "needed" ? "Schedule" : "Mark done"}
                  </button>
                  <button
                    onClick={() => patch(t, { status: "skipped" }, "status")}
                    disabled={!!busy}
                    className="btn btn-secondary"
                  >
                    Skip
                  </button>
                </div>
              )}
            </div>

            {/* Two columns, not three — same reason as the booking-request card:
                this sits in a ~630px container, and a third column squeezed the
                scheduled date down to "mm/dd/yy". */}
            <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 border-t border-line pt-3 sm:grid-cols-2">
              <FieldRow icon="user" label="Cleaner">
                <TextField
                  value={t.cleaner_name}
                  busy={busy === "cleaner_name"}
                  onSave={(v) => patch(t, { cleaner_name: v }, "cleaner_name")}
                />
              </FieldRow>
              <FieldRow icon="phone" label="Cleaner ph.">
                <TextField
                  value={t.cleaner_phone}
                  busy={busy === "cleaner_phone"}
                  onSave={(v) => patch(t, { cleaner_phone: v }, "cleaner_phone")}
                />
              </FieldRow>
              <FieldRow icon="calendar" label="Scheduled">
                <DateField
                  value={t.scheduled_at ? t.scheduled_at.slice(0, 10) : ""}
                  busy={busy === "scheduled_at"}
                  onSave={(v) =>
                    patch(
                      t,
                      {
                        scheduled_at: v || null,
                        status:
                          v && t.status === "needed" ? "scheduled" : t.status,
                      },
                      "scheduled_at",
                    )
                  }
                />
              </FieldRow>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
