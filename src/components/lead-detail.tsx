"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge, GradePill } from "@/components/status";
import { desiredRange, leadAiStatus, leadAutonomy } from "@/lib/lead-format";
import { formatDate, formatDateTime, formatRelative } from "@/lib/format";
import { htmlToText } from "@/lib/email-text";
import {
  convertLeadToReservation,
  moveLeadStage,
  setLeadArchived,
  updateLeadEmail,
} from "@/actions/leads";
import {
  approveQueuedReply,
  engageLead,
  pauseLead,
  resolveAttention,
} from "@/actions/conversation";
import { Conversation } from "@/components/conversation";
import { BookingRequestCard } from "@/components/booking-request-card";
import type { BookingRequestWithContext } from "@/actions/booking-requests";
import { gradeFromScore, type MatrixResult } from "@/lib/lead-matrix";
import {
  LEAD_STAGES,
  LEAD_STAGE_LABELS,
  type EmailTemplate,
  type Lead,
  type LeadMessage,
} from "@/lib/types";

export function LeadDetail({
  lead,
  propertyName,
  messages,
  templates = [],
  match = null,
  requests = [],
}: {
  lead: Lead;
  propertyName: string | null;
  messages: LeadMessage[];
  templates?: EmailTemplate[];
  match?: MatrixResult | null;
  requests?: BookingRequestWithContext[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  // At most one request is ever open at a time; it takes over the attention slot.
  const pendingRequest = requests.find((r) => r.status === "pending") ?? null;
  const reasons = Array.isArray(lead.score_reasons) ? lead.score_reasons : [];
  const range = desiredRange(lead.desired_check_in, lead.desired_check_out);
  // The clickable FF thread: the raw "Reply to This Message" link, falling back to
  // external_id for older leads captured before ff_thread_url existed (when it's a URL).
  const ffThreadUrl =
    lead.ff_thread_url ||
    (lead.external_id && /^https?:\/\//i.test(lead.external_id)
      ? lead.external_id
      : null);
  // Show the original email readably — strip markup when the stored body is HTML.
  const originalEmail = lead.raw_email
    ? /<[a-z][\s\S]*>/i.test(lead.raw_email)
      ? htmlToText(lead.raw_email)
      : lead.raw_email
    : null;

  function run(fn: () => Promise<unknown>) {
    start(async () => {
      setErr(null);
      try {
        await fn();
        router.refresh();
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      }
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      {/* conversation column */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-1 text-[20px] font-semibold tracking-tight text-ink">
            {lead.guest_name || "Unknown guest"}
          </h1>
          {match && <GradePill grade={gradeFromScore(match.overall)} label="Fit" />}
          {(() => {
            const a = leadAutonomy(lead);
            return <Badge tone={a.tone}>{a.label}</Badge>;
          })()}
          {(() => {
            const s = leadAiStatus(lead);
            // The richer "what the AI last did" lives here, at detail altitude.
            return <Badge tone={s.tone}>{s.label}</Badge>;
          })()}
          {lead.archived && <Badge tone="neutral">Archived</Badge>}
        </div>

        {/* Archived is a separate axis from stage — the lead keeps whatever
            stage it reached. Say so plainly and make it one click to undo:
            an archived lead is invisible on the board, in the inbox badge and
            (unless it has a pending request) in the requests queue, so the
            state has to be obvious wherever you land. */}
        {lead.archived && (
          <section className="card flex flex-wrap items-center justify-between gap-3 border-line bg-surface-2 p-4">
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-ink">
                Archived{lead.archived_at ? ` ${formatRelative(lead.archived_at)}` : ""}
              </div>
              <p className="mt-1 text-[13px] text-muted">
                Hidden from the pipeline board and the inbox. Still{" "}
                {LEAD_STAGE_LABELS[lead.stage].toLowerCase()} — unarchiving puts
                it back exactly where it was.
              </p>
            </div>
            <button
              onClick={() => run(() => setLeadArchived(lead.id, false))}
              disabled={pending}
              className="btn btn-primary shrink-0 disabled:opacity-50"
            >
              {pending ? "Unarchiving…" : "Unarchive"}
            </button>
          </section>
        )}

        {/* AI-idle banner (auto-outreach off for this lead) */}
        {!lead.auto_engage && (
          <section className="card border-accent/30 bg-accent-soft/40 p-4">
            <div className="text-[13px] font-semibold text-ink">AI is idle</div>
            <p className="mt-1 text-[13px] text-muted">
              Auto-outreach is off for this lead — the AI won&apos;t reply until you
              let it, or you can message the lead yourself below.
            </p>
            <button
              onClick={() =>
                run(async () => {
                  const r = await engageLead(lead.id);
                  if (!r.ok) throw new Error(r.error ?? "Couldn't engage.");
                })
              }
              disabled={pending}
              className="btn btn-primary mt-3 disabled:opacity-50"
            >
              Let AI take over
            </button>
          </section>
        )}

        {/* A pending booking request is the thing needing you — show the actual
            submitted form with its decision, not the one-line summary. */}
        {pendingRequest && (
          <section>
            <div className="mb-1.5 text-[13px] font-semibold text-ink">
              ⚠ Booking request
            </div>
            <BookingRequestCard
              request={pendingRequest}
              onChanged={() => router.refresh()}
            />
          </section>
        )}

        {/* needs-attention banner */}
        {lead.needs_attention && !pendingRequest && (
          <section className="card border-warm/40 bg-warm/5 p-4">
            <div className="text-[13px] font-semibold text-ink">
              ⚠ Needs you
            </div>
            <p className="mt-1 text-[13px] text-muted">
              {lead.attention_reason || "The AI paused this conversation for you."}
            </p>
            {lead.draft_body ? (
              <div className="mt-3">
                <div className="mb-1 text-[12px] text-faint">
                  AI&apos;s proposed reply:
                </div>
                <p className="whitespace-pre-wrap rounded-md bg-app p-3 text-[13px] leading-relaxed text-ink">
                  {lead.draft_body}
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    onClick={() =>
                      run(async () => {
                        const r = await approveQueuedReply(lead.id);
                        if (!r.ok) throw new Error(r.error ?? "Couldn't send.");
                      })
                    }
                    disabled={pending}
                    className="btn btn-primary disabled:opacity-50"
                  >
                    Approve &amp; send
                  </button>
                  <button
                    onClick={() => run(() => resolveAttention(lead.id))}
                    disabled={pending}
                    className="btn btn-secondary disabled:opacity-50"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => run(() => resolveAttention(lead.id))}
                disabled={pending}
                className="btn btn-secondary mt-3 disabled:opacity-50"
              >
                Mark handled
              </button>
            )}
          </section>
        )}

        {/* transcript + composer — the shared conversation surface (pipeline lens) */}
        <Conversation
          lead={lead}
          messages={messages}
          templates={templates}
          variant="pipeline"
        />

        {/* AI read */}
        {(lead.profile_summary || reasons.length > 0) && (
          <section className="card p-4">
            <h2 className="mb-2 text-[13px] font-semibold text-ink">AI read</h2>
            {lead.profile_summary && (
              <p className="text-[13px] leading-relaxed text-ink">
                {lead.profile_summary}
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {lead.profession && <Badge tone="info">{lead.profession}</Badge>}
              {lead.employer && <Badge tone="neutral">{lead.employer}</Badge>}
            </div>
            {reasons.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {reasons.map((r, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center gap-1.5 rounded-[7px] px-2.5 py-1 text-[11.5px] font-semibold"
                    style={{ background: "#EAF1E7", color: "#4F6B4A" }}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ background: "#4F6B4A" }}
                    />
                    {r}
                  </span>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Fit matrix — the deterministic lead-quality breakdown (lead-matrix.ts) */}
        {match && <FitMatrix match={match} />}

        {/* original email — the raw FF notification, for when the parse missed something */}
        {originalEmail && (
          <section className="card p-4">
            <details>
              <summary className="cursor-pointer text-[13px] font-semibold text-ink">
                Original email
              </summary>
              <pre className="mt-3 max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-md bg-app p-3 text-[12.5px] leading-relaxed text-muted">
                {originalEmail}
              </pre>
            </details>
          </section>
        )}

        {err && <p className="text-[13px] text-expense">{err}</p>}
      </div>

      {/* rail */}
      <aside className="flex flex-col gap-4">
        <section className="card p-4">
          <h2 className="mb-3 text-[12px] font-semibold uppercase tracking-wide text-muted">
            Lead
          </h2>
          <dl className="space-y-2.5 text-[13px]">
            <Row label="Stage">
              <select
                value={lead.stage}
                disabled={pending}
                onChange={(e) =>
                  run(() => moveLeadStage(lead.id, e.target.value as Lead["stage"]))
                }
                className="w-full rounded-md border border-line bg-app px-2 py-1 text-[13px] text-ink outline-none focus:border-accent"
              >
                {LEAD_STAGES.map((s) => (
                  <option key={s} value={s}>
                    {LEAD_STAGE_LABELS[s]}
                  </option>
                ))}
              </select>
            </Row>
            <Row label="Source">{lead.source}</Row>
            <Row label="Email">
              <EditableEmail
                value={lead.guest_email}
                disabled={pending}
                onSave={(v) => run(async () => {
                  const res = await updateLeadEmail(lead.id, v);
                  if (!res.ok) throw new Error(res.error ?? "Couldn't save that email.");
                })}
              />
            </Row>
            <Row label="Phone">
              {lead.guest_phone ? (
                <a
                  href={`tel:${lead.guest_phone}`}
                  className="text-accent hover:underline"
                >
                  {lead.guest_phone}
                </a>
              ) : (
                "—"
              )}
            </Row>
            <Row label="Property">{propertyName || "—"}</Row>
            <Row label="Dates">{range || "—"}</Row>
            <Row label="Added">{formatDateTime(lead.created_at)}</Row>
            {ffThreadUrl && (
              <Row label="FF thread">
                <a
                  href={ffThreadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-accent hover:underline"
                >
                  Open in Furnished Finder →
                </a>
              </Row>
            )}
            {lead.asked_discount != null && (
              <Row label="Asked price">${lead.asked_discount}</Row>
            )}
          </dl>
        </section>

        <section className="card p-4">
          <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-muted">
            Portal
          </h2>
          {lead.portal_token ? (
            <a
              href={`/portal/${lead.portal_token}`}
              target="_blank"
              rel="noopener noreferrer"
              className="truncate text-[13px] text-accent hover:opacity-80"
            >
              /portal/{lead.portal_token.slice(0, 10)}…
            </a>
          ) : (
            <p className="text-[13px] text-faint">No portal link.</p>
          )}
        </section>

        <section className="card p-4">
          <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-muted">
            Convert
          </h2>
          {lead.reservation_id ? (
            <a
              href={`/reservations/${lead.reservation_id}`}
              className="text-[13px] text-accent hover:opacity-80"
            >
              View reservation →
            </a>
          ) : pendingRequest ? (
            // Defer to the request card above — two buttons that both create a
            // reservation, one of which ignores what the guest asked for, is a
            // trap. Approve is the path when a request is open.
            <p className="text-[13px] text-muted">
              Approve the booking request above to create the reservation.
            </p>
          ) : (
            <button
              onClick={() =>
                run(async () => {
                  const r = await convertLeadToReservation(lead.id);
                  if (!r.ok) throw new Error(r.error ?? "Couldn't convert.");
                  if (r.reservationId)
                    router.push(`/reservations/${r.reservationId}`);
                })
              }
              disabled={pending}
              className="btn btn-primary w-full disabled:opacity-50"
            >
              Convert to reservation
            </button>
          )}
        </section>

        {lead.auto_engage && (
          <button
            onClick={() => run(() => pauseLead(lead.id))}
            disabled={pending}
            className="self-start text-[12px] font-medium text-muted transition-colors hover:text-ink disabled:opacity-50"
          >
            ⏸ Pause AI on this lead
          </button>
        )}

        {/* Only the archive direction lives down here; unarchiving is the
            banner's job, where the state is actually visible. */}
        {!lead.archived && (
          <button
            onClick={() => run(() => setLeadArchived(lead.id, true))}
            disabled={pending}
            className="self-start text-[12px] font-medium text-muted transition-colors hover:text-ink disabled:opacity-50"
          >
            ✦ Archive lead
          </button>
        )}
      </aside>
    </div>
  );
}

// Click-to-edit email. Reads as the mailto link it has always been until you
// click it, so the rail stays scannable and the affordance only costs a hover.
// Saves on blur or Enter, reverts on Escape.
function EditableEmail({
  value,
  disabled,
  onSave,
}: {
  value: string | null;
  disabled?: boolean;
  onSave: (v: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");

  function commit() {
    setEditing(false);
    const next = draft.trim() || null;
    if (next !== value) onSave(next);
  }

  if (!editing) {
    return (
      <span className="inline-flex max-w-full items-baseline gap-1.5">
        {value ? (
          <a
            href={`mailto:${value}`}
            className="min-w-0 truncate text-accent hover:underline"
          >
            {value}
          </a>
        ) : (
          <span className="text-faint">—</span>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setDraft(value ?? "");
            setEditing(true);
          }}
          className="shrink-0 text-[11.5px] text-muted transition-colors hover:text-ink disabled:opacity-50"
        >
          {value ? "Edit" : "Add"}
        </button>
      </span>
    );
  }

  return (
    <input
      autoFocus
      type="email"
      inputMode="email"
      value={draft}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        } else if (e.key === "Escape") {
          setDraft(value ?? "");
          setEditing(false);
        }
      }}
      placeholder="guest@example.com"
      className="field-touch w-full rounded-md border border-line-strong bg-app px-2 py-1 text-right text-[13px] text-ink outline-none placeholder:text-faint focus:border-accent"
    />
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 flex-1 text-right text-ink">{children}</dd>
    </div>
  );
}

// The deterministic fit breakdown: best-fit property, its next vacancy, and each
// scored factor as a 0–100 bar. Complements the AI tier with something auditable.
function FitMatrix({ match }: { match: MatrixResult }) {
  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-ink">Fit matrix</h2>
        <GradePill grade={gradeFromScore(match.overall)} label="Fit" />
      </div>
      {match.propertyName && (
        <p className="mb-3 text-[12px] text-muted">
          Best match: <span className="text-ink">{match.propertyName}</span>
          {match.nextFree && (
            <>
              {" "}
              · next vacancy{" "}
              <span className="tabular-nums text-ink">
                {formatDate(match.nextFree)}
              </span>
            </>
          )}
        </p>
      )}
      <div className="space-y-2.5">
        {match.factors.map((f) => (
          <div key={f.key}>
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium text-ink">{f.label}</span>
              <GradePill grade={gradeFromScore(f.score)} />
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-app">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${f.score}%`,
                  background: f.score >= 75 ? "#4F6B4A" : f.score >= 50 ? "#C9A98E" : "#C24A20",
                }}
              />
            </div>
            <p className="mt-0.5 text-[11.5px] leading-snug text-faint">{f.detail}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
