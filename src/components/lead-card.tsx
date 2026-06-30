"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge, GRADE_COLOR, GradePill, NO_GRADE } from "@/components/status";
import { desiredRange, leadAutonomy, leadEngagement } from "@/lib/lead-format";
import { moveLeadStage } from "@/actions/leads";
import { engageLead } from "@/actions/conversation";
import {
  cardGrades,
  gradeFromScore,
  type Grade,
  type MatrixResult,
} from "@/lib/lead-matrix";
import {
  LEAD_STAGES,
  LEAD_STAGE_LABELS,
  type Lead,
  type LeadAutonomy,
} from "@/lib/types";

// One labelled grade cell in the on-card breakdown (Vacancy / Stay / Tenant).
function GradeCell({ label, grade }: { label: string; grade: Grade | null }) {
  const c = grade ? GRADE_COLOR[grade] : NO_GRADE;
  return (
    <div
      className="flex flex-col items-center gap-0.5 rounded-md py-1"
      style={{ background: c.bg }}
    >
      <span
        className="text-[9px] font-semibold uppercase tracking-wide"
        style={{ color: c.fg, opacity: 0.85 }}
      >
        {label}
      </span>
      <span
        className="text-[15px] font-bold leading-none"
        style={{ color: c.fg }}
      >
        {grade ?? "—"}
      </span>
    </div>
  );
}

export function LeadCard({
  lead,
  propertyName,
  match = null,
  autonomy,
}: {
  lead: Lead;
  propertyName: string | null;
  match?: MatrixResult | null;
  autonomy?: LeadAutonomy;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const range = desiredRange(lead.desired_check_in, lead.desired_check_out);
  const driving = leadAutonomy(lead, autonomy);
  const engagement = leadEngagement(lead);
  const grades = match ? cardGrades(match) : null;
  const overallGrade = match ? gradeFromScore(match.overall) : null;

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
        {overallGrade && (
          <span className="shrink-0">
            <GradePill grade={overallGrade} label="Fit" />
          </span>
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

      {/* The three tracked elements, graded A–D, at a glance. */}
      {grades && (
        <div className="mt-2 grid grid-cols-3 gap-1">
          <GradeCell label="Vacancy" grade={grades.vacancy} />
          <GradeCell label="Stay" grade={grades.stay} />
          <GradeCell label="Tenant" grade={grades.tenant} />
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <Badge tone={driving.tone}>{driving.label}</Badge>
        <Badge tone={engagement.tone}>{engagement.label}</Badge>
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
