"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/status";
import { desiredRange, tierTone } from "@/lib/lead-format";
import {
  approveDraft,
  convertLeadToReservation,
  moveLeadStage,
  regenerateDraft,
  updateDraft,
} from "@/actions/leads";
import {
  LEAD_STAGES,
  LEAD_STAGE_LABELS,
  type Lead,
} from "@/lib/types";

export function LeadDetail({
  lead,
  propertyName,
}: {
  lead: Lead;
  propertyName: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [subject, setSubject] = useState(lead.draft_subject ?? "");
  const [body, setBody] = useState(lead.draft_body ?? "");

  const reasons = Array.isArray(lead.score_reasons) ? lead.score_reasons : [];
  const signals = Array.isArray(
    (lead.enrichment as { signals?: unknown })?.signals,
  )
    ? ((lead.enrichment as { signals: string[] }).signals)
    : [];
  const range = desiredRange(lead.desired_check_in, lead.desired_check_out);
  const sent = lead.draft_status === "sent";

  function run(fn: () => Promise<void>, okMsg?: string) {
    start(async () => {
      setErr(null);
      setMsg(null);
      try {
        await fn();
        if (okMsg) setMsg(okMsg);
        router.refresh();
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      }
    });
  }

  function copyPortal() {
    if (!lead.portal_token) return;
    const url = `${window.location.origin}/portal/${lead.portal_token}`;
    navigator.clipboard?.writeText(url);
    setMsg("Portal link copied.");
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      {/* main column */}
      <div className="flex flex-col gap-5">
        {/* header */}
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
          {lead.needs_review && <Badge tone="warm">Needs review</Badge>}
        </div>

        {/* inquiry */}
        <section className="card p-4">
          <h2 className="mb-2 text-[13px] font-semibold text-ink">Inquiry</h2>
          {lead.inquiry_message ? (
            <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink">
              {lead.inquiry_message}
            </p>
          ) : (
            <p className="text-[13px] text-faint">No message captured.</p>
          )}
        </section>

        {/* AI profile + score */}
        {(lead.profile_summary || lead.profession || reasons.length > 0) && (
          <section className="card p-4">
            <h2 className="mb-2 text-[13px] font-semibold text-ink">
              AI read
            </h2>
            {lead.profile_summary && (
              <p className="text-[13px] leading-relaxed text-ink">
                {lead.profile_summary}
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {lead.profession && <Badge tone="info">{lead.profession}</Badge>}
              {lead.employer && <Badge tone="neutral">{lead.employer}</Badge>}
              {signals.map((s, i) => (
                <Badge key={i} tone="neutral">
                  {s}
                </Badge>
              ))}
            </div>
            {reasons.length > 0 && (
              <ul className="mt-3 list-disc space-y-1 pl-5 text-[12px] text-muted">
                {reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* first response draft */}
        <section className="card p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-ink">
              First response
            </h2>
            <Badge tone={sent ? "success" : "info"}>
              {sent ? "Replied" : lead.draft_status === "drafted" ? "Draft" : "Not drafted"}
            </Badge>
          </div>

          {sent ? (
            <div className="text-[13px] text-muted">
              <div className="font-medium text-ink">{lead.draft_subject}</div>
              <p className="mt-1 whitespace-pre-wrap leading-relaxed">
                {lead.draft_body}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Subject"
                className="w-full rounded-md border border-line bg-app px-2.5 py-1.5 text-[13px] text-ink outline-none placeholder:text-faint focus:border-accent"
              />
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={8}
                placeholder="The AI draft will appear here. Generate one with Regenerate."
                className="w-full rounded-md border border-line bg-app px-2.5 py-2 text-[13px] leading-relaxed text-ink outline-none placeholder:text-faint focus:border-accent"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => run(() => regenerateDraft(lead.id), "Draft regenerated.")}
                  disabled={pending}
                  className="btn btn-secondary disabled:opacity-50"
                >
                  Regenerate
                </button>
                <button
                  onClick={() =>
                    run(() => updateDraft(lead.id, subject, body), "Draft saved.")
                  }
                  disabled={pending || !body.trim()}
                  className="btn btn-secondary disabled:opacity-50"
                >
                  Save
                </button>
                <button
                  onClick={() =>
                    run(async () => {
                      // Save edits first so we send exactly what's shown.
                      if (body.trim()) await updateDraft(lead.id, subject, body);
                      const r = await approveDraft(lead.id);
                      if (!r.ok) throw new Error(r.error ?? "Couldn't send.");
                    }, "Sent.")
                  }
                  disabled={pending || !body.trim()}
                  className="btn btn-primary disabled:opacity-50"
                >
                  {lead.guest_email ? "Approve & send" : "Approve (post to FF)"}
                </button>
              </div>
            </div>
          )}
        </section>

        {msg && <p className="text-[13px] text-income">{msg}</p>}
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
            <Row label="Email">{lead.guest_email || "—"}</Row>
            <Row label="Phone">{lead.guest_phone || "—"}</Row>
            <Row label="Property">{propertyName || "—"}</Row>
            <Row label="Dates">{range || "—"}</Row>
          </dl>
        </section>

        <section className="card p-4">
          <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-muted">
            Portal
          </h2>
          {lead.portal_token ? (
            <div className="flex flex-col gap-2">
              <a
                href={`/portal/${lead.portal_token}`}
                target="_blank"
                rel="noopener noreferrer"
                className="truncate text-[13px] text-accent hover:opacity-80"
              >
                /portal/{lead.portal_token.slice(0, 10)}…
              </a>
              <button onClick={copyPortal} className="btn btn-secondary self-start">
                Copy link
              </button>
            </div>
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
                }, "Converted.")
              }
              disabled={pending}
              className="btn btn-primary w-full disabled:opacity-50"
            >
              Convert to reservation
            </button>
          )}
        </section>
      </aside>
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
