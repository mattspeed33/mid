import Link from "next/link";
import { listLeads, listArchivedLeads } from "@/actions/leads";
import { listProperties } from "@/actions/properties";
import { matchLeads } from "@/actions/lead-match";
import { gradeFromScore } from "@/lib/lead-matrix";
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
  searchParams: Promise<{ view?: string; window?: string }>;
}) {
  const { view: viewParam, window: windowParam } = await searchParams;
  const archivedView = viewParam === "archived";
  const view = viewParam === "list" ? "list" : "board";
  const showAll = windowParam === "all";

  const [leads, properties, settings] = await Promise.all([
    archivedView
      ? listArchivedLeads()
      : listLeads({ windowDays: showAll ? null : 14 }),
    listProperties(),
    getSettings(),
  ]);
  const propName = Object.fromEntries(properties.map((p) => [p.id, p.name]));
  // Best-fit match per lead (live, against the whole portfolio + current calendar).
  const matches = await matchLeads(leads);

  const active = leads.filter((l) => l.stage !== "lost");
  const aTier = active.filter(
    (l) => matches[l.id] && gradeFromScore(matches[l.id].overall) === "A",
  ).length;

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
            <PipelineBoard
              leads={leads}
              view="list"
              propName={propName}
              matches={matches}
              autonomy={settings.lead_autonomy}
            />
          )
        ) : leads.length === 0 ? (
          <EmptyPipeline />
        ) : (
          <PipelineBoard
            leads={leads}
            view={view}
            propName={propName}
            matches={matches}
            autonomy={settings.lead_autonomy}
          />
        )}
      </div>

      {/* Trailing-window caption + escape hatch. The default board is a 2-week
          snapshot; "Show all" drops the window to surface older, un-swept leads. */}
      {!archivedView && (
        <p className="mt-3 text-[12px] text-faint">
          {showAll ? (
            <>
              Showing all leads ·{" "}
              <Link
                href={view === "list" ? "/pipeline?view=list" : "/pipeline"}
                className="text-muted hover:text-ink hover:underline"
              >
                Last 14 days
              </Link>
            </>
          ) : (
            <>
              Showing the last 14 days ·{" "}
              <Link
                href={
                  view === "list"
                    ? "/pipeline?view=list&window=all"
                    : "/pipeline?window=all"
                }
                className="text-muted hover:text-ink hover:underline"
              >
                Show all
              </Link>
            </>
          )}
        </p>
      )}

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

function EmptyPipeline() {
  return (
    <div className="card border-dashed py-16 text-center">
      <p className="text-[15px] font-semibold text-ink">No leads yet</p>
      <p className="mx-auto mt-2 max-w-md text-[13px] leading-relaxed text-muted">
        Leads land here automatically. Connect Gmail in{" "}
        <Link href="/settings" className="text-accent hover:underline">
          Settings
        </Link>{" "}
        — new Furnished Finder messages are read from your inbox, and the AI
        enriches, scores, and replies for you.
      </p>
    </div>
  );
}
