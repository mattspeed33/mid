"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LeadCard } from "@/components/lead-card";
import { Badge, GradePill } from "@/components/status";
import { desiredRange, leadAutonomy, leadEngagement } from "@/lib/lead-format";
import { moveLeadStage } from "@/actions/leads";
import { gradeFromScore, type MatrixResult } from "@/lib/lead-matrix";
import {
  LEAD_STAGES,
  LEAD_STAGE_LABELS,
  type Lead,
  type LeadAutonomy,
  type LeadStage,
} from "@/lib/types";

// The pipeline. Board = a Kanban column per stage with drag-and-drop; list = a
// flat scannable table. Both link into the lead detail.
export function PipelineBoard({
  leads,
  view,
  propName,
  matches,
  autonomy,
}: {
  leads: Lead[];
  view: "board" | "list";
  propName: Record<string, string>;
  matches: Record<string, MatrixResult>;
  autonomy: LeadAutonomy;
}) {
  if (view === "list")
    return (
      <PipelineList
        leads={leads}
        propName={propName}
        matches={matches}
        autonomy={autonomy}
      />
    );
  return (
    <KanbanBoard
      leads={leads}
      propName={propName}
      matches={matches}
      autonomy={autonomy}
    />
  );
}

function KanbanBoard({
  leads,
  propName,
  matches,
  autonomy,
}: {
  leads: Lead[];
  propName: Record<string, string>;
  matches: Record<string, MatrixResult>;
  autonomy: LeadAutonomy;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [overStage, setOverStage] = useState<LeadStage | null>(null);

  const byStage = new Map<LeadStage, Lead[]>();
  for (const s of LEAD_STAGES) byStage.set(s, []);
  for (const l of leads) byStage.get(l.stage)?.push(l);

  // Always show the active journey columns; only show 'lost' when it has cards.
  const stages = LEAD_STAGES.filter(
    (s) => s !== "lost" || (byStage.get(s)?.length ?? 0) > 0,
  );

  function dropOn(stage: LeadStage, leadId: string) {
    setOverStage(null);
    if (!leadId) return;
    // No-op if dropped on the column it already lives in.
    const lead = leads.find((l) => l.id === leadId);
    if (!lead || lead.stage === stage) return;
    start(async () => {
      await moveLeadStage(leadId, stage);
      router.refresh();
    });
  }

  return (
    <div
      className={`-mx-8 overflow-x-auto px-8 pb-4 ${pending ? "opacity-70" : ""}`}
    >
      <div className="flex gap-3" style={{ minWidth: "min-content" }}>
        {stages.map((stage) => {
          const items = byStage.get(stage) ?? [];
          const isOver = overStage === stage;
          return (
            <section key={stage} className="flex w-72 shrink-0 flex-col">
              <div className="mb-2 flex items-center justify-between px-1">
                <h2 className="text-[12px] font-semibold uppercase tracking-wide text-muted">
                  {LEAD_STAGE_LABELS[stage]}
                </h2>
                <span className="text-[12px] tabular-nums text-faint">
                  {items.length}
                </span>
              </div>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (overStage !== stage) setOverStage(stage);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  dropOn(stage, e.dataTransfer.getData("text/plain"));
                }}
                className="flex min-h-[120px] flex-1 flex-col gap-2 rounded-lg p-2 transition-colors"
                style={{
                  background: isOver ? "#EEECE6" : "rgba(241,234,220,0.4)",
                  outline: isOver ? "1.5px dashed #C9A98E" : "1.5px dashed transparent",
                }}
              >
                {items.length === 0 ? (
                  <p className="px-1 py-6 text-center text-[12px] text-faint">
                    {isOver ? "Drop here" : "—"}
                  </p>
                ) : (
                  items.map((l) => (
                    <LeadCard
                      key={l.id}
                      lead={l}
                      propertyName={
                        l.property_id ? propName[l.property_id] ?? null : null
                      }
                      match={matches[l.id] ?? null}
                      autonomy={autonomy}
                    />
                  ))
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function PipelineList({
  leads,
  propName,
  matches,
  autonomy,
}: {
  leads: Lead[];
  propName: Record<string, string>;
  matches: Record<string, MatrixResult>;
  autonomy: LeadAutonomy;
}) {
  return (
    <section className="card overflow-hidden">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-faint">
            <th className="px-4 py-2 font-medium">Guest</th>
            <th className="px-4 py-2 font-medium">Fit</th>
            <th className="px-4 py-2 font-medium">Stage</th>
            <th className="px-4 py-2 font-medium">Property</th>
            <th className="px-4 py-2 font-medium">Dates</th>
            <th className="px-4 py-2 font-medium">Engagement</th>
            <th className="px-4 py-2 font-medium">Driving</th>
          </tr>
        </thead>
        <tbody>
          {leads.map((l) => (
            <tr
              key={l.id}
              className="border-b border-line/60 last:border-0 hover:bg-hover/60"
            >
              <td className="px-4 py-2">
                <Link
                  href={`/leads/${l.id}`}
                  className="font-medium text-ink hover:text-accent"
                >
                  {l.guest_name || "Unknown guest"}
                </Link>
              </td>
              <td className="px-4 py-2">
                {matches[l.id] ? (
                  <GradePill grade={gradeFromScore(matches[l.id].overall)} />
                ) : (
                  <span className="text-faint">—</span>
                )}
              </td>
              <td className="px-4 py-2 text-muted">
                {LEAD_STAGE_LABELS[l.stage]}
              </td>
              <td className="px-4 py-2 text-muted">
                {l.property_id
                  ? propName[l.property_id] ?? "—"
                  : matches[l.id]?.propertyName
                    ? `${matches[l.id].propertyName} ?`
                    : "—"}
              </td>
              <td className="px-4 py-2 tabular-nums text-muted">
                {desiredRange(l.desired_check_in, l.desired_check_out) || "—"}
              </td>
              <td className="px-4 py-2">
                {(() => {
                  const e = leadEngagement(l);
                  return <Badge tone={e.tone}>{e.label}</Badge>;
                })()}
              </td>
              <td className="px-4 py-2">
                {(() => {
                  const a = leadAutonomy(l, autonomy);
                  return <Badge tone={a.tone}>{a.label}</Badge>;
                })()}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
