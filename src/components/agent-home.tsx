import Link from "next/link";
import { formatRelative } from "@/lib/format";
import { StatusIcon, Badge } from "@/components/status";
import { PageHeader } from "@/components/page-header";
import { LEAD_STAGE_LABELS, type Lead, type LeadStage } from "@/lib/types";
import type { AgentMetrics, AiActivityItem } from "@/actions/agent-activity";
import {
  OnboardingChecklist,
  type OnboardingStep,
} from "@/components/onboarding-checklist";

// The GTM home: it proves the AI earned its keep. Metric band (time-saved is the
// emphasized figure), the operator's "needs you" queue, a live feed of what the AI
// did, and a compact pipeline summary that hands off to the full board at /pipeline.

// The stages worth surfacing as a funnel snapshot on the home.
const SUMMARY_STAGES: LeadStage[] = [
  "new",
  "contacted",
  "portal_opened",
  "screening",
  "active",
];

export function AgentHome({
  companyName,
  metrics,
  activity,
  attention,
  stageCounts,
  activeCount,
  ingestAddress,
  hasLeads,
  onboarding,
  autoOutreach,
}: {
  companyName: string;
  metrics: AgentMetrics;
  activity: AiActivityItem[];
  attention: Lead[];
  stageCounts: Record<string, number>;
  activeCount: number;
  ingestAddress: string | null;
  hasLeads: boolean;
  onboarding: OnboardingStep[];
  autoOutreach: boolean;
}) {
  return (
    <div className="paper-surface min-h-full">
      <div className="mx-auto max-w-[1100px] px-8 py-8">
      <PageHeader
        eyebrow="Nº 01 · Home"
        title={`Welcome back`}
        meta={`What ${companyName === "Modernova" ? "your AI" : companyName + "'s AI"} handled over the last ${metrics.rangeDays} days`}
        action={
          <div className="flex items-center gap-2.5">
            <Link
              href="/settings"
              title="Change in Settings → AI & Pipeline"
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[12.5px] text-muted transition-colors hover:text-ink"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  background: autoOutreach
                    ? "var(--color-income)"
                    : "var(--color-warm)",
                }}
              />
              Auto-outreach {autoOutreach ? "on" : "off"}
            </Link>
            <Link
              href="/pipeline"
              className="btn btn-secondary px-3.5 py-2 text-[13px]"
            >
              Open pipeline →
            </Link>
          </div>
        }
      />

      <OnboardingChecklist steps={onboarding} />

      {/* Metric band — one quiet card, equal-weight stats, time saved emphasized. */}
      <div className="mt-6 card flex flex-col divide-y divide-line sm:flex-row sm:divide-x sm:divide-y-0">
        <Metric label="Leads handled" value={metrics.leadsHandled} />
        <Metric label="Qualified & routed" value={metrics.qualifiedRouted} />
        <Metric label="Replies sent" value={metrics.repliesSent} />
        <Metric
          label="Time saved"
          value={`${metrics.hoursSaved} hrs`}
          accent
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-[1.4fr_1fr]">
        {/* Recent AI activity feed */}
        <section className="card p-0">
          <h2 className="border-b border-line px-5 py-3.5 font-serif text-[17px] font-semibold">
            Recent AI activity
          </h2>
          {activity.length === 0 ? (
            <div className="px-5 py-10 text-center text-[13px] text-muted">
              {hasLeads
                ? "No AI activity yet — it appears here as leads come in."
                : "When a lead arrives, the AI enriches, scores, and replies. You'll see each step here."}
            </div>
          ) : (
            <ul>
              {activity.map((a) => (
                <li key={a.id}>
                  <Link
                    href={`/leads/${a.leadId}`}
                    className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-hover"
                  >
                    <StatusIcon tone={a.tone} size={22} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] text-ink">
                        <span className="font-semibold">
                          {a.guestName ?? "Lead"}
                        </span>{" "}
                        <span className="text-muted">— {a.detail}</span>
                      </span>
                    </span>
                    <time className="shrink-0 text-[12px] tabular-nums text-faint">
                      {formatRelative(a.createdAt)}
                    </time>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="flex flex-col gap-5">
          {/* Needs-you queue — the operator's real action list. */}
          <section className="card p-0">
            <h2 className="flex items-center justify-between border-b border-line px-5 py-3.5 font-serif text-[17px] font-semibold">
              Needs you
              {attention.length > 0 && (
                <Badge tone="warm">{attention.length}</Badge>
              )}
            </h2>
            {attention.length === 0 ? (
              <div className="px-5 py-8 text-center text-[13px] text-muted">
                All clear — the AI has it handled.
              </div>
            ) : (
              <ul>
                {attention.slice(0, 6).map((l) => (
                  <li key={l.id}>
                    <Link
                      href={`/leads/${l.id}`}
                      className="block px-5 py-3 transition-colors hover:bg-hover"
                    >
                      <span className="block truncate text-[14px] font-semibold text-ink">
                        {l.guest_name ?? "Lead"}
                      </span>
                      <span className="mt-0.5 block truncate text-[12.5px] text-muted">
                        {l.attention_reason ?? "Needs your attention."}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Pipeline summary → full board. */}
          <section className="card p-5">
            <h2 className="flex items-center justify-between font-serif text-[17px] font-semibold">
              Pipeline
              <Link
                href="/pipeline"
                className="text-[12.5px] font-semibold text-accent hover:opacity-80"
              >
                Open board →
              </Link>
            </h2>
            <p className="mt-0.5 text-[12.5px] text-muted">
              {activeCount} active {activeCount === 1 ? "lead" : "leads"}
            </p>
            <div className="mt-3.5 flex flex-col gap-2">
              {SUMMARY_STAGES.map((s) => (
                <div
                  key={s}
                  className="flex items-center justify-between text-[13px]"
                >
                  <span className="text-muted">{LEAD_STAGE_LABELS[s]}</span>
                  <span className="tabular-nums text-ink">
                    {stageCounts[s] ?? 0}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* First-run hint (full onboarding lands in a later phase). */}
      {!hasLeads && ingestAddress && (
        <p className="mx-auto mt-6 max-w-md text-center text-[12px] leading-relaxed text-muted">
          To capture leads by email, forward your Furnished Finder notifications
          to{" "}
          <code className="rounded bg-surface-2 px-1.5 py-0.5 text-[12px] text-ink">
            {ingestAddress}
          </code>
        </p>
      )}
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  accent,
}: {
  label: string;
  value: string | number;
  accent?: boolean;
}) {
  return (
    <div className="flex-1 px-5 py-4">
      <div
        className="font-serif text-[30px] font-medium leading-none tabular-nums"
        style={accent ? { color: "var(--color-accent)" } : undefined}
      >
        {value}
      </div>
      <div className="mt-1.5 text-[13px] text-muted">{label}</div>
    </div>
  );
}
