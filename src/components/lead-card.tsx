"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/status";
import {
  desiredRange,
  draftStatusLabel,
  draftStatusTone,
  tierTone,
} from "@/lib/lead-format";
import { approveDraft, moveLeadStage } from "@/actions/leads";
import {
  LEAD_STAGES,
  LEAD_STAGE_LABELS,
  type Lead,
} from "@/lib/types";

// One lead on the Kanban board: tier, fit score, desired dates, a draft chip, a
// stage select (drag comes later), and a one-tap Approve & send when a draft is
// waiting. The title links to the full lead.
export function LeadCard({
  lead,
  propertyName,
}: {
  lead: Lead;
  propertyName: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const range = desiredRange(lead.desired_check_in, lead.desired_check_out);

  function changeStage(stage: string) {
    start(async () => {
      await moveLeadStage(lead.id, stage as Lead["stage"]);
      router.refresh();
    });
  }

  function approve() {
    start(async () => {
      setError(null);
      const r = await approveDraft(lead.id);
      if (!r.ok) setError(r.error ?? "Couldn't send.");
      router.refresh();
    });
  }

  return (
    <div className="card p-3">
      <div className="flex items-start justify-between gap-2">
        <Link
          href={`/leads/${lead.id}`}
          className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink hover:text-accent"
        >
          {lead.guest_name || "Unknown guest"}
        </Link>
        {lead.score_tier && (
          <Badge tone={tierTone(lead.score_tier)}>
            {lead.score_tier}
            {lead.score != null ? ` · ${lead.score}` : ""}
          </Badge>
        )}
      </div>

      {propertyName && (
        <div className="mt-1 truncate text-[12px] text-muted">{propertyName}</div>
      )}
      {range && (
        <div className="mt-0.5 text-[12px] tabular-nums text-faint">{range}</div>
      )}
      {lead.profile_summary && (
        <p className="mt-2 line-clamp-2 text-[12px] leading-snug text-muted">
          {lead.profile_summary}
        </p>
      )}

      <div className="mt-2.5 flex items-center gap-1.5">
        <Badge tone={draftStatusTone(lead.draft_status)}>
          {draftStatusLabel(lead.draft_status)}
        </Badge>
        {lead.needs_review && <Badge tone="warm">Needs review</Badge>}
      </div>

      {error && <p className="mt-2 text-[12px] text-expense">{error}</p>}

      <div className="mt-3 flex items-center gap-2">
        <select
          value={lead.stage}
          disabled={pending}
          onChange={(e) => changeStage(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-line bg-app px-2 py-1 text-[12px] text-ink outline-none focus:border-accent"
          aria-label="Move stage"
        >
          {LEAD_STAGES.map((s) => (
            <option key={s} value={s}>
              {LEAD_STAGE_LABELS[s]}
            </option>
          ))}
        </select>
        {lead.draft_status === "drafted" && (
          <button
            onClick={approve}
            disabled={pending}
            className="btn btn-primary shrink-0 px-2.5 py-1 text-[12px] disabled:opacity-50"
          >
            {pending ? "…" : "Approve"}
          </button>
        )}
      </div>
    </div>
  );
}
