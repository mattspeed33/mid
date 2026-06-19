"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/status";
import { desiredRange, tierTone } from "@/lib/lead-format";
import { formatDateTime } from "@/lib/format";
import { htmlToText } from "@/lib/email-text";
import {
  convertLeadToReservation,
  moveLeadStage,
  setLeadArchived,
} from "@/actions/leads";
import {
  approveQueuedReply,
  engageLead,
  resolveAttention,
  sendOperatorMessage,
} from "@/actions/conversation";
import {
  LEAD_STAGES,
  LEAD_STAGE_LABELS,
  type Lead,
  type LeadMessage,
} from "@/lib/types";

export function LeadDetail({
  lead,
  propertyName,
  messages,
}: {
  lead: Lead;
  propertyName: string | null;
  messages: LeadMessage[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [reply, setReply] = useState("");

  const reasons = Array.isArray(lead.score_reasons) ? lead.score_reasons : [];
  const range = desiredRange(lead.desired_check_in, lead.desired_check_out);
  // The clickable FF thread: the raw "Reply to This Message" link, falling back to
  // external_id for older leads captured before ff_thread_url existed (when it's a URL).
  const ffThreadUrl =
    lead.ff_thread_url ||
    (lead.external_id && /^https?:\/\//i.test(lead.external_id)
      ? lead.external_id
      : null);
  // Can we actually deliver a reply? Traveler messages carry an FF reply target;
  // direct (housing-request) leads carry the traveler's email. With neither, the
  // parse missed the contact — sends would silently fail, so guide the operator.
  const canReply = !!(lead.ff_reply_to || lead.guest_email);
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

  function send() {
    const text = reply.trim();
    if (!text) return;
    run(async () => {
      const r = await sendOperatorMessage(lead.id, text);
      if (!r.ok) throw new Error(r.error ?? "Couldn't send.");
      setReply("");
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      {/* conversation column */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[20px] font-semibold tracking-tight text-ink">
            {lead.guest_name || "Unknown guest"}
          </h1>
          {lead.score_tier && (
            <Badge tone={tierTone(lead.score_tier)}>
              Tier {lead.score_tier}
              {lead.score != null ? ` · ${lead.score}/100` : ""}
            </Badge>
          )}
        </div>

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

        {/* needs-attention banner */}
        {lead.needs_attention && (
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

        {/* transcript */}
        <section className="card p-4">
          <h2 className="mb-3 text-[13px] font-semibold text-ink">
            Conversation
          </h2>
          {messages.length === 0 ? (
            <p className="text-[13px] text-faint">No messages yet.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {messages.map((m) => (
                <Bubble key={m.id} m={m} />
              ))}
            </div>
          )}

          {/* operator composer */}
          <div className="mt-4 border-t border-line pt-3">
            {canReply ? (
              <>
                <textarea
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  rows={3}
                  placeholder="Jump in and reply as yourself…"
                  className="w-full resize-y rounded-md border border-line bg-app px-2.5 py-2 text-[13px] leading-relaxed text-ink outline-none placeholder:text-faint focus:border-accent"
                />
                <div className="mt-2 flex items-center gap-2">
                  <button
                    onClick={send}
                    disabled={pending || !reply.trim()}
                    className="btn btn-primary disabled:opacity-50"
                  >
                    Send reply
                  </button>
                  <span className="text-[12px] text-faint">
                    Sends your reply to the lead.
                  </span>
                </div>
              </>
            ) : (
              <p className="text-[13px] leading-relaxed text-muted">
                No reply address was captured for this lead, so messages can&apos;t be
                sent from here.{" "}
                {ffThreadUrl ? (
                  <a
                    href={ffThreadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent hover:underline"
                  >
                    Reply on Furnished Finder →
                  </a>
                ) : (
                  "Open the original email below for the traveler's details."
                )}
              </p>
            )}
          </div>
        </section>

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
              {lead.guest_email ? (
                <a
                  href={`mailto:${lead.guest_email}`}
                  className="text-accent hover:underline"
                >
                  {lead.guest_email}
                </a>
              ) : (
                "—"
              )}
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

        <button
          onClick={() => run(() => setLeadArchived(lead.id, !lead.archived))}
          disabled={pending}
          className="self-start text-[12px] font-medium text-muted transition-colors hover:text-ink disabled:opacity-50"
        >
          {lead.archived ? "↩ Unarchive lead" : "✦ Archive lead"}
        </button>
      </aside>
    </div>
  );
}

function Bubble({ m }: { m: LeadMessage }) {
  const ai = m.direction === "out";
  return (
    <div className={`flex ${ai ? "justify-end" : "justify-start"}`}>
      <div
        className="flex max-w-[600px] flex-col"
        style={{ alignItems: ai ? "flex-end" : "flex-start" }}
      >
        <div className="mb-1.5 flex items-center gap-1.5 px-0.5 text-[11.5px] font-semibold text-faint">
          <span>{ai ? (m.ai_generated ? "Modernova AI" : "You") : "Traveler"}</span>
          {ai && !m.posted_at && (
            <span style={{ color: "#C24A20" }}>· unsent</span>
          )}
        </div>
        <div
          className="whitespace-pre-wrap px-[18px] py-[15px] text-[14.5px] leading-[1.6]"
          style={
            ai
              ? {
                  background: "#141312",
                  color: "#fff",
                  borderRadius: "18px 18px 6px 18px",
                  boxShadow: "0 8px 22px -14px rgba(20,19,18,0.5)",
                }
              : {
                  background: "#fff",
                  color: "#3A3833",
                  border: "1px solid #E4E2DC",
                  borderRadius: "18px 18px 18px 6px",
                  boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
                }
          }
        >
          {m.body}
        </div>
      </div>
    </div>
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
