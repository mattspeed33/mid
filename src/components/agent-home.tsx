import Link from "next/link";
import { formatDate, formatMoney, formatRelative } from "@/lib/format";
import type { BookingRequestWithContext } from "@/actions/booking-requests";
import type { PaymentActivityItem } from "@/actions/payments";
import { StatusIcon, Badge } from "@/components/status";
import { PageHeader } from "@/components/page-header";
import type { Lead, LeadAutonomy } from "@/lib/types";
import type { AgentMetrics, AiActivityItem } from "@/actions/agent-activity";
import {
  OnboardingChecklist,
  type OnboardingStep,
} from "@/components/onboarding-checklist";

// The command center ("Today"): the operator opens here to answer one question —
// what needs me, and what did the AI do while I was gone? So "Needs you" leads,
// the value/proof-of-work metrics sit above the fold, and a live activity feed
// proves the AI earned its keep. The full funnel lives at /pipeline, not here.

export function AgentHome({
  companyName,
  metrics,
  activity,
  attention,
  requests = [],
  payments = [],
  pipelineValue,
  activeCount,
  hasLeads,
  onboarding,
  autonomy,
}: {
  companyName: string;
  metrics: AgentMetrics;
  activity: AiActivityItem[];
  attention: Lead[];
  requests?: BookingRequestWithContext[];
  payments?: PaymentActivityItem[];
  pipelineValue: number;
  activeCount: number;
  hasLeads: boolean;
  onboarding: OnboardingStep[];
  autonomy: LeadAutonomy;
}) {
  // The current AI mode, glanceable in the header (full control in Settings).
  const mode =
    autonomy === "auto"
      ? { label: "Autopilot", color: "var(--color-income)" }
      : autonomy === "review"
        ? { label: "Review", color: "var(--color-warm)" }
        : { label: "Off", color: "var(--color-faint)" };
  return (
    <div className="paper-surface min-h-full">
      <div className="mx-auto max-w-[1100px] px-8 py-8">
        <PageHeader
          eyebrow="Nº 01 · Home"
          title="Today"
          meta={`What ${companyName === "Modernova" ? "your AI" : companyName + "'s AI"} handled over the last ${metrics.rangeDays} days`}
          action={
            <div className="flex items-center gap-2.5">
              <Link
                href="/settings"
                title="AI autonomy — change in Settings → AI & Pipeline"
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[12.5px] text-muted transition-colors hover:text-ink"
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ background: mode.color }}
                />
                AI: {mode.label}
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

        {/* Booking requests outrank everything else: a guest is waiting on a
            yes or no, and the dates stay bookable until you answer. */}
        <PendingRequests requests={requests} />

        {/* Needs you — the action list leads, because that's why you're here. */}
        <NeedsYou attention={attention} />

        {/* Money moving. Sits under the action lists: a failed payment needs
            you, but the rest is news rather than work. */}
        <PaymentActivity items={payments} />

        {/* Value + proof-of-work. Pipeline value (money in play) is the headline. */}
        <div className="mt-5 card flex flex-col divide-y divide-line sm:flex-row sm:divide-x sm:divide-y-0">
          <Metric
            label="Pipeline /mo"
            value={`$${pipelineValue.toLocaleString()}`}
            accent
          />
          <Metric label="Leads handled" value={metrics.leadsHandled} />
          <Metric label="Replies sent" value={metrics.repliesSent} />
          <Metric label="Time saved" value={`${metrics.hoursSaved} hrs`} />
        </div>

        {/* Recent AI activity — proof the AI worked while you were away. */}
        <section className="mt-5 card p-0">
          <h2 className="flex items-center justify-between border-b border-line px-5 py-3.5 font-serif text-[17px] font-semibold">
            Recent AI activity
            <Link
              href="/pipeline"
              className="text-[12.5px] font-semibold text-accent hover:opacity-80"
            >
              {activeCount} active · Open board →
            </Link>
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

        {/* First-run hint. */}
        {!hasLeads && (
          <p className="mx-auto mt-6 max-w-md text-center text-[12px] leading-relaxed text-muted">
            Connect Gmail in{" "}
            <Link href="/settings" className="text-accent hover:underline">
              Settings
            </Link>{" "}
            and new Furnished Finder messages land here automatically — the AI
            reads them and replies by email as you.
          </p>
        )}
      </div>
    </div>
  );
}

// Guests waiting on a yes/no. Rendered only when there are any — unlike
// "Needs you" there's no reassuring empty state, because an empty queue is the
// normal condition and doesn't need saying twice.
function PendingRequests({
  requests,
}: {
  requests: BookingRequestWithContext[];
}) {
  if (requests.length === 0) return null;
  return (
    <section
      className="mt-6 card p-0"
      style={{ boxShadow: "0 0 0 1px var(--color-accent), var(--shadow-card)" }}
    >
      <h2 className="flex items-center justify-between px-5 py-3.5 font-serif text-[17px] font-semibold text-ink">
        <span>Booking requests</span>
        <Badge tone="warm">{requests.length}</Badge>
      </h2>
      <ul className="border-t border-line">
        {requests.slice(0, 6).map((r) => (
          <li key={r.id} className="border-b border-line last:border-0">
            <Link
              href="/requests"
              className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-hover"
            >
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-semibold text-ink">
                  {r.guest_name ?? "Guest"} · {r.property_name}
                </span>
                <span className="mt-0.5 block truncate text-[12.5px] text-muted">
                  {formatDate(r.check_in)} → {formatDate(r.check_out)} ·{" "}
                  {r.nights} {r.nights === 1 ? "night" : "nights"}
                  {r.guests ? ` · ${r.guests} guests` : ""}
                  {r.bringing_pet ? " · pet" : ""}
                  {r.quoted_total != null
                    ? ` · ${formatMoney(r.quoted_total)}`
                    : ""}
                </span>
              </span>
              <span className="shrink-0 text-[12.5px] font-semibold text-accent">
                Answer →
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {requests.length > 6 && (
        <Link
          href="/requests"
          className="block border-t border-line px-5 py-2.5 text-[12.5px] font-semibold text-accent hover:bg-hover"
        >
          {requests.length - 6} more waiting → Open requests
        </Link>
      )}
    </section>
  );
}

// What Stripe has done lately. Failures float to the top and carry the warm
// outline — they're the only rows here that are work rather than news. Renders
// nothing until Stripe has actually done something, so a workspace that hasn't
// taken a payment yet doesn't get an empty panel explaining itself.
function PaymentActivity({ items }: { items: PaymentActivityItem[] }) {
  if (items.length === 0) return null;

  const failed = items.filter((i) => i.tone === "failed");
  const rest = items.filter((i) => i.tone !== "failed");
  const ordered = [...failed, ...rest].slice(0, 6);

  return (
    <section
      className="mt-6 card p-0"
      style={
        failed.length
          ? { boxShadow: "0 0 0 1px var(--color-warm), var(--shadow-card)" }
          : undefined
      }
    >
      <h2 className="flex items-center justify-between px-5 py-3.5 font-serif text-[17px] font-semibold text-ink">
        <span>Payments</span>
        {failed.length > 0 && <Badge tone="expense">{failed.length} failed</Badge>}
      </h2>
      <ul className="border-t border-line">
        {ordered.map((p) => (
          <li key={p.id} className="border-b border-line last:border-0">
            <Link
              href={`/reservations/${p.reservationId}`}
              className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-hover"
            >
              <span className="flex min-w-0 items-start gap-2.5">
                <span
                  aria-hidden
                  className="mt-[5px] h-2 w-2 shrink-0 rounded-full"
                  style={{
                    background:
                      p.tone === "failed"
                        ? "var(--color-expense)"
                        : p.tone === "received"
                          ? "var(--color-income)"
                          : "var(--color-faint)",
                  }}
                />
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-semibold text-ink">
                    {p.detail}
                  </span>
                  <span className="mt-0.5 block truncate text-[12.5px] text-muted">
                    {p.guestName ?? "Guest"}
                    {p.propertyName ? ` · ${p.propertyName}` : ""} ·{" "}
                    {formatRelative(p.createdAt)}
                  </span>
                </span>
              </span>
              <span className="shrink-0 text-[12.5px] font-semibold text-accent">
                {p.tone === "failed" ? "Fix →" : "Open →"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Populated → a prominent action list. Empty (the good state) → a calm one-line
// reassurance, not a hollow empty card.
function NeedsYou({ attention }: { attention: Lead[] }) {
  if (attention.length === 0) {
    return (
      <div className="mt-6 flex items-center gap-2.5 rounded-[var(--radius)] border border-line bg-surface px-5 py-3.5">
        <StatusIcon tone="success" size={20} />
        <span className="text-[13.5px] text-muted">
          All clear — the AI has every conversation handled.
        </span>
      </div>
    );
  }
  return (
    <section
      className="mt-6 card p-0"
      style={{ boxShadow: "0 0 0 1px var(--color-warm), var(--shadow-card)" }}
    >
      <h2 className="flex items-center justify-between px-5 py-3.5 font-serif text-[17px] font-semibold text-ink">
        <span className="flex items-center gap-2">
          ⚠ Needs you
        </span>
        <Badge tone="warm">{attention.length}</Badge>
      </h2>
      <ul className="border-t border-line">
        {attention.slice(0, 6).map((l) => (
          <li key={l.id} className="border-b border-line last:border-0">
            <Link
              href={`/leads/${l.id}`}
              className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-hover"
            >
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-semibold text-ink">
                  {l.guest_name ?? "Lead"}
                </span>
                <span className="mt-0.5 block truncate text-[12.5px] text-muted">
                  {l.attention_reason ?? "Needs your attention."}
                </span>
              </span>
              <span className="shrink-0 text-[12.5px] font-semibold text-accent">
                Review →
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {attention.length > 6 && (
        <Link
          href="/pipeline"
          className="block border-t border-line px-5 py-2.5 text-[12.5px] font-semibold text-accent hover:bg-hover"
        >
          {attention.length - 6} more waiting → Open pipeline
        </Link>
      )}
    </section>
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
