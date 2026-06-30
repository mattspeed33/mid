"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/status";
import {
  desiredRange,
  leadAiStatus,
  leadEngagement,
  tierTone,
} from "@/lib/lead-format";
import { moveLeadStage } from "@/actions/leads";
import { engageLead } from "@/actions/conversation";
import type { MatrixResult } from "@/lib/lead-matrix";
import { LEAD_STAGES, LEAD_STAGE_LABELS, type Lead } from "@/lib/types";

export function LeadCard({
  lead,
  propertyName,
  match = null,
}: {
  lead: Lead;
  propertyName: string | null;
  match?: MatrixResult | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const range = desiredRange(lead.desired_check_in, lead.desired_check_out);
  const status = leadAiStatus(lead);
  const engagement = leadEngagement(lead);

  function changeStage(stage: string) {
    start(async () => {
      await moveLeadStage(lead.id, stage as Lead["stage"]);
      router.refresh();
    });
  }

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", lead.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      aria-label={`${lead.guest_name || "Lead"} — drag to move stage, or use the stage menu below`}
      className={`card cursor-grab p-3 transition-shadow duration-150 hover:shadow-pop focus-within:ring-1 focus-within:ring-accent/50 active:cursor-grabbing ${
        lead.needs_attention ? "ring-1 ring-warm/40" : ""
      }`}
      style={{ transitionTimingFunction: "var(--ease-out-quint)" }}
    >
      <div className="flex items-start justify-between gap-2">
        <Link
          href={`/leads/${lead.id}`}
          draggable={false}
          className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink hover:text-accent"
        >
          {lead.guest_name || "Unknown guest"}
        </Link>
        {match && (
          <Badge tone={tierTone(match.tier)}>Fit {match.overall}</Badge>
        )}
      </div>

      {propertyName ? (
        <div className="mt-1 truncate text-[12px] text-muted">{propertyName}</div>
      ) : (
        match?.propertyName && (
          <div className="mt-1 truncate text-[12px] text-muted">
            {match.propertyName}{" "}
            <span className="text-faint">· suggested</span>
          </div>
        )
      )}
      {range && (
        <div className="mt-0.5 text-[12px] tabular-nums text-faint">{range}</div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <Badge tone={engagement.tone}>{engagement.label}</Badge>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      {lead.needs_attention && lead.attention_reason && (
        <p className="mt-1.5 line-clamp-2 text-[12px] leading-snug text-muted">
          {lead.attention_reason}
        </p>
      )}

      {!lead.auto_engage && (
        <button
          onClick={() =>
            start(async () => {
              await engageLead(lead.id);
              router.refresh();
            })
          }
          disabled={pending}
          className="btn btn-primary mt-2 w-full px-2 py-1 text-[12px] disabled:opacity-50"
        >
          Let AI take over
        </button>
      )}

      <div className="mt-3">
        <select
          value={lead.stage}
          disabled={pending}
          onChange={(e) => changeStage(e.target.value)}
          className="w-full rounded-md border border-line bg-app px-2 py-1 text-[12px] text-ink outline-none focus:border-accent"
          aria-label="Move stage"
        >
          {LEAD_STAGES.map((s) => (
            <option key={s} value={s}>
              {LEAD_STAGE_LABELS[s]}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
