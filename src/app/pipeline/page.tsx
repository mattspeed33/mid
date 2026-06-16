import {
  listLeads,
  listArchivedLeads,
  getLeadIngestAddress,
} from "@/actions/leads";
import { listProperties } from "@/actions/properties";
import { getSettings } from "@/actions/settings";
import { PageHeader } from "@/components/page-header";
import { PipelineBoard } from "@/components/pipeline-board";
import { PipelineViewToggle } from "@/components/pipeline-view-toggle";
import { LEAD_STAGE_LABELS } from "@/lib/types";

export const dynamic = "force-dynamic";

// The full pipeline: every lead from FF inquiry → active tenant. The home (/) is
// the AI activity dashboard that fronts this board.
export default async function PipelinePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { view: viewParam } = await searchParams;
  const archivedView = viewParam === "archived";
  const view = viewParam === "list" ? "list" : "board";

  const [leads, properties, settings] = await Promise.all([
    archivedView ? listArchivedLeads() : listLeads(),
    listProperties(),
    getSettings(),
  ]);
  const propName = Object.fromEntries(properties.map((p) => [p.id, p.name]));

  const active = leads.filter((l) => l.stage !== "lost");
  const aTier = active.filter((l) => l.score_tier === "A").length;

  return (
    <div className="mx-auto max-w-[1400px] px-8 py-8">
      <PageHeader
        eyebrow="Nº 02 · Pipeline"
        title="Pipeline"
        action={
          <div className="flex items-center gap-3">
            <span className="text-[13px] text-muted">
              {active.length} active
              {aTier > 0 ? ` · ${aTier} A-tier` : ""}
            </span>
            <PipelineViewToggle />
          </div>
        }
      />

      <div className="mt-6">
        {archivedView ? (
          leads.length === 0 ? (
            <div className="card border-dashed py-16 text-center text-[14px] text-muted">
              No archived leads.
            </div>
          ) : (
            <PipelineBoard leads={leads} view="list" propName={propName} />
          )
        ) : leads.length === 0 ? (
          <EmptyPipeline ingestAddress={await getLeadIngestAddress()} />
        ) : (
          <PipelineBoard leads={leads} view={view} propName={propName} />
        )}
      </div>

      {/* Tiny legend so the stages read clearly on first run. */}
      {leads.length > 0 && view === "board" && (
        <p className="mt-4 text-[12px] text-faint">
          Stages: {Object.values(LEAD_STAGE_LABELS).slice(0, 7).join(" · ")}
        </p>
      )}

      {settings.lead_autonomy === "auto" && (
        <p className="mt-2 text-[12px] text-faint">
          Autopilot is on — new leads are auto-replied. Change this in Settings →
          AI &amp; Pipeline.
        </p>
      )}
    </div>
  );
}

function EmptyPipeline({ ingestAddress }: { ingestAddress: string | null }) {
  return (
    <div className="card border-dashed py-16 text-center">
      <p className="text-[15px] font-semibold text-ink">No leads yet</p>
      <p className="mx-auto mt-2 max-w-md text-[13px] leading-relaxed text-muted">
        Leads land here automatically. The Furnished Finder agent posts new
        inquiries, and the AI enriches, scores, and drafts your first reply.
      </p>
      {ingestAddress && (
        <p className="mx-auto mt-4 max-w-md text-[12px] leading-relaxed text-faint">
          To capture by email, forward your Furnished Finder notifications to:
          <br />
          <code className="mt-1 inline-block rounded bg-surface-2 px-2 py-1 text-[12px] text-ink">
            {ingestAddress}
          </code>
        </p>
      )}
    </div>
  );
}
