import Link from "next/link";
import { LeadCard } from "@/components/lead-card";
import { Badge } from "@/components/status";
import {
  desiredRange,
  draftStatusLabel,
  draftStatusTone,
  tierTone,
} from "@/lib/lead-format";
import {
  LEAD_STAGES,
  LEAD_STAGE_LABELS,
  type Lead,
  type LeadStage,
} from "@/lib/types";

// The pipeline. Board = a Kanban column per stage (the product's home screen);
// list = a flat scannable table. Both link into the lead detail.
export function PipelineBoard({
  leads,
  view,
  propName,
}: {
  leads: Lead[];
  view: "board" | "list";
  propName: Map<string, string>;
}) {
  if (view === "list") return <PipelineList leads={leads} propName={propName} />;

  const byStage = new Map<LeadStage, Lead[]>();
  for (const s of LEAD_STAGES) byStage.set(s, []);
  for (const l of leads) byStage.get(l.stage)?.push(l);

  // Always show the active journey columns; only show 'lost' when it has cards.
  const stages = LEAD_STAGES.filter(
    (s) => s !== "lost" || (byStage.get(s)?.length ?? 0) > 0,
  );

  return (
    <div className="-mx-8 overflow-x-auto px-8 pb-4">
      <div className="flex gap-3" style={{ minWidth: "min-content" }}>
        {stages.map((stage) => {
          const items = byStage.get(stage) ?? [];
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
              <div className="flex flex-col gap-2 rounded-lg bg-surface-2/40 p-2">
                {items.length === 0 ? (
                  <p className="px-1 py-6 text-center text-[12px] text-faint">
                    —
                  </p>
                ) : (
                  items.map((l) => (
                    <LeadCard
                      key={l.id}
                      lead={l}
                      propertyName={
                        l.property_id ? propName.get(l.property_id) ?? null : null
                      }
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
}: {
  leads: Lead[];
  propName: Map<string, string>;
}) {
  return (
    <section className="card overflow-hidden">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-faint">
            <th className="px-4 py-2 font-medium">Guest</th>
            <th className="px-4 py-2 font-medium">Tier</th>
            <th className="px-4 py-2 font-medium">Stage</th>
            <th className="px-4 py-2 font-medium">Property</th>
            <th className="px-4 py-2 font-medium">Dates</th>
            <th className="px-4 py-2 font-medium">Draft</th>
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
                {l.score_tier ? (
                  <Badge tone={tierTone(l.score_tier)}>
                    {l.score_tier}
                    {l.score != null ? ` · ${l.score}` : ""}
                  </Badge>
                ) : (
                  <span className="text-faint">—</span>
                )}
              </td>
              <td className="px-4 py-2 text-muted">
                {LEAD_STAGE_LABELS[l.stage]}
              </td>
              <td className="px-4 py-2 text-muted">
                {l.property_id ? propName.get(l.property_id) ?? "—" : "—"}
              </td>
              <td className="px-4 py-2 tabular-nums text-muted">
                {desiredRange(l.desired_check_in, l.desired_check_out) || "—"}
              </td>
              <td className="px-4 py-2">
                <Badge tone={draftStatusTone(l.draft_status)}>
                  {draftStatusLabel(l.draft_status)}
                </Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
