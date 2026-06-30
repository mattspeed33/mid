"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addLeadNote, sendOperatorMessage } from "@/actions/conversation";
import { deleteLead, updateLeadConversation } from "@/actions/leads";
import { renderTemplateForLead } from "@/actions/email";
import { Badge } from "@/components/status";
import { leadAutonomy } from "@/lib/lead-format";
import { formatRelative } from "@/lib/format";
import {
  PLATFORMS,
  type EmailTemplate,
  type Lead,
  type LeadMessage,
  type Platform,
  type Property,
  type Reservation,
} from "@/lib/types";

// The one conversation surface, shared by both lenses. The pipeline opens it for
// "move the deal" (rail handles stage/score/convert; this is just the transcript +
// composer). The inbox opens it for "reply now" (this also owns the editable
// header: guest, subject, channel, linked property/reservation, archive/delete).
// Either way it's the SAME messages and the SAME composer — messaging belongs to
// the conversation, not to whichever list you arrived from.
export function Conversation({
  lead,
  messages,
  templates = [],
  properties = [],
  reservations = [],
  variant,
  onError,
}: {
  lead: Lead;
  messages: LeadMessage[];
  templates?: EmailTemplate[];
  properties?: Property[];
  reservations?: Reservation[];
  variant: "inbox" | "pipeline";
  onError?: (m: string) => void;
}) {
  if (variant === "inbox") {
    return (
      <InboxConversation
        lead={lead}
        messages={messages}
        templates={templates}
        properties={properties}
        reservations={reservations}
        onError={onError ?? (() => {})}
      />
    );
  }
  return (
    <PipelineConversation lead={lead} messages={messages} templates={templates} />
  );
}

/* ---------- the message + composer core (shared by both variants) ---------- */

function Composer({
  lead,
  templates,
  onError,
  compact,
}: {
  lead: Lead;
  templates: EmailTemplate[];
  onError: (m: string) => void;
  compact?: boolean; // pipeline card styling vs. inbox journal styling
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [body, setBody] = useState("");
  const [noteMode, setNoteMode] = useState(false);

  // Where a reply can actually go: an FF thread target or the guest's email. With
  // neither, sends would silently fail — guide the operator instead.
  const canReply = !!(lead.ff_reply_to || lead.guest_email);
  const ffThreadUrl =
    lead.ff_thread_url ||
    (lead.external_id && /^https?:\/\//i.test(lead.external_id)
      ? lead.external_id
      : null);
  const hasTemplates = templates.some((t) => t.enabled);

  function applyTemplate(id: string) {
    if (!id) return;
    start(async () => {
      const r = await renderTemplateForLead(lead.id, id);
      if (r) {
        setBody(r.body);
        setNoteMode(false);
      } else onError("Couldn't load that template.");
    });
  }

  function send() {
    const text = body.trim();
    if (!text) return;
    setBody("");
    start(async () => {
      try {
        const r = noteMode
          ? await addLeadNote(lead.id, text)
          : await sendOperatorMessage(lead.id, text);
        if (!r.ok) {
          setBody(text);
          onError(r.error ?? "Couldn't send.");
          return;
        }
        router.refresh();
      } catch (e) {
        setBody(text);
        onError("Couldn't send. Check your connection.");
        console.error(e);
      }
    });
  }

  const chip =
    "h-8 rounded-[9px] border border-line-strong bg-surface px-2.5 text-[13px] text-muted outline-none transition-colors hover:border-faint focus:border-accent";

  // No reply target and trying to reply (not a note): explain + offer the FF thread.
  const blockedReply = !noteMode && !canReply;

  return (
    <div className={compact ? "border-t border-line pt-3" : ""}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex gap-1 rounded-[11px] bg-surface-2 p-1">
          <button
            type="button"
            onClick={() => setNoteMode(false)}
            className="rounded-lg px-4 py-[7px] text-[13px] font-semibold transition-colors"
            style={
              !noteMode
                ? { background: "#fff", color: "#141312", boxShadow: "0 1px 3px rgba(43,38,32,0.1)" }
                : { color: "#6B6A66" }
            }
          >
            Reply
          </button>
          <button
            type="button"
            onClick={() => setNoteMode(true)}
            className="rounded-lg px-4 py-[7px] text-[13px] font-semibold transition-colors"
            style={
              noteMode
                ? { background: "#EEECE6", color: "#6B6A66", boxShadow: "0 1px 3px rgba(43,38,32,0.08)" }
                : { color: "#6B6A66" }
            }
          >
            Internal note
          </button>
        </div>
        {!noteMode && hasTemplates && (
          <select value="" onChange={(e) => applyTemplate(e.target.value)} className={chip}>
            <option value="">Template…</option>
            {templates
              .filter((t) => t.enabled)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
        )}
      </div>

      {blockedReply && (
        <p className="mb-2 text-[12.5px] leading-relaxed text-muted">
          No reply address for this conversation, so a reply can&apos;t be sent.{" "}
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
            "Add the guest's email above to send. (You can still log an internal note.)"
          )}
        </p>
      )}

      <div className="relative">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
          }}
          rows={compact ? 3 : undefined}
          placeholder={
            noteMode
              ? "Write an internal note (only you see this)…"
              : "Write your reply… (⌘/Ctrl+Enter to send)"
          }
          className={
            compact
              ? "w-full resize-y rounded-md border border-line bg-app px-2.5 py-2 text-[13px] leading-relaxed text-ink outline-none placeholder:text-faint focus:border-accent"
              : "h-[84px] w-full resize-none rounded-[14px] px-4 py-3.5 text-[14.5px] leading-relaxed text-ink outline-none transition-all focus:shadow-[0_0_0_3px_rgba(182,90,54,0.08)]"
          }
          style={
            compact
              ? undefined
              : { background: noteMode ? "#FAFAF8" : "#fff", border: "1px solid #D8D4CB" }
          }
        />
        <button
          type="button"
          onClick={send}
          disabled={pending || !body.trim() || blockedReply}
          className={
            compact
              ? "btn btn-primary mt-2 disabled:opacity-50"
              : "btn btn-primary absolute bottom-3 right-3 disabled:opacity-50"
          }
        >
          {noteMode ? "Add note" : "Send reply"}
        </button>
      </div>
    </div>
  );
}

function Bubble({ m, guestName }: { m: LeadMessage; guestName: string | null }) {
  if (m.kind === "note") {
    return (
      <div className="my-1.5 flex justify-center">
        <div
          className="inline-flex items-center gap-2 rounded-[999px] px-4 py-2 text-[13px] font-semibold"
          style={{ background: "#EEECE6", color: "#6B6A66", border: "1px solid #D8D4CB" }}
        >
          <span>✎</span> {m.body}
        </div>
      </div>
    );
  }
  const out = m.direction === "out";
  const who = out ? (m.ai_generated ? "Modernova AI" : "You") : guestName || "Guest";
  return (
    <div className={`flex ${out ? "justify-end" : "justify-start"}`}>
      <div
        className="flex max-w-[600px] flex-col"
        style={{ alignItems: out ? "flex-end" : "flex-start" }}
      >
        <div className="mb-1.5 flex items-center gap-1.5 px-0.5 text-[11.5px] font-semibold text-faint">
          <span>{who}</span>
          <span>· {formatRelative(m.posted_at ?? m.created_at)}</span>
          {out && !m.posted_at && <span style={{ color: "#C24A20" }}>· unsent</span>}
        </div>
        <div
          className="whitespace-pre-wrap px-[18px] py-[15px] text-[14.5px] leading-[1.6]"
          style={
            out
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

/* ---------- pipeline lens: transcript + composer inside a card ---------- */

function PipelineConversation({
  lead,
  messages,
  templates,
}: {
  lead: Lead;
  messages: LeadMessage[];
  templates: EmailTemplate[];
}) {
  const [err, setErr] = useState<string | null>(null);
  return (
    <section className="card p-4">
      <h2 className="mb-3 text-[13px] font-semibold text-ink">Conversation</h2>
      {messages.length === 0 ? (
        <p className="text-[13px] text-faint">No messages yet.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {messages.map((m) => (
            <Bubble key={m.id} m={m} guestName={lead.guest_name} />
          ))}
        </div>
      )}
      <div className="mt-4">
        <Composer lead={lead} templates={templates} onError={setErr} compact />
      </div>
      {err && <p className="mt-2 text-[13px] text-expense">{err}</p>}
    </section>
  );
}

/* ---------- inbox lens: full reading pane (editable header + transcript) ---------- */

function InboxConversation({
  lead,
  messages,
  templates,
  properties,
  reservations,
  onError,
}: {
  lead: Lead;
  messages: LeadMessage[];
  templates: EmailTemplate[];
  properties: Property[];
  reservations: Reservation[];
  onError: (m: string) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [subject, setSubject] = useState(lead.subject ?? "");
  const [armed, setArmed] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const propName = new Map(properties.map((p) => [p.id, p.name]));

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  function patch(p: Parameters<typeof updateLeadConversation>[1]) {
    start(async () => {
      try {
        await updateLeadConversation(lead.id, p);
        router.refresh();
      } catch (e) {
        onError("Couldn't update the conversation.");
        console.error(e);
      }
    });
  }

  function remove() {
    start(async () => {
      try {
        await deleteLead(lead.id);
        router.push("/inbox");
      } catch (e) {
        onError("Couldn't delete the conversation.");
        console.error(e);
      }
    });
  }

  const s = leadStatus(lead);
  const chip =
    "flex items-center gap-2 rounded-[9px] border border-line-strong bg-surface px-3 py-2 text-[13px] text-muted transition-colors hover:border-faint";

  return (
    <>
      {/* journal margin rule */}
      <div
        className="pointer-events-none absolute bottom-0 left-[30px] top-0 z-0 w-px"
        style={{ background: "rgba(20,19,18,0.06)" }}
      />

      {/* header */}
      <header className="relative z-[1] border-b border-line py-[18px] pl-12 pr-8">
        <div className="eyebrow mb-3.5 flex items-center justify-between gap-2 tracking-[0.08em]">
          <span>Plate · {lead.source}</span>
          <span className="inline-flex items-center gap-2">
            {(() => {
              const a = leadAutonomy(lead);
              return <Badge tone={a.tone}>{a.label}</Badge>;
            })()}
            <span className="inline-flex items-center gap-[7px]" style={{ color: s.color }}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.dot }} />
              {s.label}
            </span>
          </span>
        </div>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <input
              defaultValue={lead.guest_name ?? ""}
              onBlur={(e) => patch({ guest_name: e.target.value || null })}
              placeholder="Guest name"
              className="w-full bg-transparent font-serif text-[24px] font-semibold text-ink outline-none placeholder:text-faint"
            />
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              onBlur={() => patch({ subject: subject.trim() || null })}
              placeholder="Subject"
              className="mt-1.5 w-full bg-transparent text-[16px] font-medium text-ink/80 outline-none placeholder:text-faint"
            />
            <input
              type="email"
              defaultValue={lead.guest_email ?? ""}
              onBlur={(e) => patch({ guest_email: e.target.value || null })}
              placeholder="guest@email.com"
              className="mt-1 w-full bg-transparent text-[13.5px] text-faint outline-none placeholder:text-faint"
            />
          </div>
          <div className="flex shrink-0 gap-2">
            <Link
              href={`/leads/${lead.id}`}
              title="Same conversation as the pipeline — replies, notes, and stage all sync"
              className="rounded-[9px] border border-line-strong bg-surface-2 px-3.5 py-2 text-[13px] font-semibold text-muted transition-colors hover:bg-line-strong hover:text-ink"
            >
              Open in pipeline
            </Link>
            <button
              type="button"
              onClick={() => patch({ archived: !lead.archived })}
              className="rounded-[9px] border border-line-strong bg-surface-2 px-3.5 py-2 text-[13px] font-semibold text-muted transition-colors hover:bg-line-strong hover:text-ink"
            >
              {lead.archived ? "Unarchive" : "Archive"}
            </button>
            {armed ? (
              <span className="inline-flex items-center gap-2">
                <button
                  type="button"
                  onClick={remove}
                  className="rounded-[9px] px-3 py-2 text-[13px] font-semibold text-accent"
                  style={{ background: "#FBE7DE", border: "1px solid #F3D6C9" }}
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setArmed(false)}
                  className="text-[13px] text-muted hover:text-ink"
                >
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setArmed(true)}
                className="rounded-[9px] px-3.5 py-2 text-[13px] font-semibold text-accent"
                style={{ background: "#FBE7DE", border: "1px solid #F3D6C9" }}
              >
                Delete
              </button>
            )}
          </div>
        </div>
        <div className="mt-[18px] flex flex-wrap gap-2.5">
          <select
            value={lead.source}
            onChange={(e) => patch({ source: e.target.value as Platform })}
            className={chip}
          >
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select
            value={lead.property_id ?? ""}
            onChange={(e) => patch({ property_id: e.target.value || null })}
            className={chip}
          >
            <option value="">No property</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={lead.reservation_id ?? ""}
            onChange={(e) => patch({ reservation_id: e.target.value || null })}
            className={chip}
          >
            <option value="">No reservation</option>
            {reservations.map((r) => (
              <option key={r.id} value={r.id}>
                {(r.guest_name || "Guest") + " · " + (propName.get(r.property_id) ?? "Unit")}
              </option>
            ))}
          </select>
          {lead.reservation_id && (
            <Link
              href={`/reservations/${lead.reservation_id}`}
              className="self-center text-[12px] font-semibold text-accent hover:opacity-80"
            >
              Open reservation →
            </Link>
          )}
        </div>
      </header>

      {/* timeline */}
      <div className="relative z-[1] flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto py-[30px] pl-12 pr-8">
        {messages.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-muted">
            No messages yet. Write a reply below to start the conversation.
          </p>
        ) : (
          messages.map((m) => <Bubble key={m.id} m={m} guestName={lead.guest_name} />)
        )}
        <div ref={bottomRef} />
      </div>

      {/* knowledge strip → leads carry the AI's knowledge; link to settings */}
      <div className="flex flex-wrap items-center gap-2.5 border-t border-line px-8 py-2.5 pl-12">
        <span className="eyebrow tracking-[0.06em]">Knowledge</span>
        <Link href="/settings" className="text-[12px] font-semibold text-accent hover:opacity-80">
          Edit in Settings →
        </Link>
      </div>

      {/* composer */}
      <div
        className="border-t border-line py-4 pl-12 pr-8"
        style={{ background: "rgba(251,248,242,0.72)", backdropFilter: "blur(2px)" }}
      >
        <Composer lead={lead} templates={templates} onError={onError} />
      </div>

      {pending && <span className="sr-only">Saving…</span>}
    </>
  );
}

// Conversation status in the medianOS taxonomy (color + edge bar):
// unread = median orange (needs you), active = live green, archived = slate.
export function leadStatus(lead: Lead): {
  label: string;
  color: string;
  dot: string;
  edge: string;
} {
  if (lead.archived)
    return { label: "Archived", color: "#9A968E", dot: "#C2BEB4", edge: "#D8D4CB" };
  if (lead.unread)
    return { label: "Unread", color: "#C24A20", dot: "#FF6A3D", edge: "#FF6A3D" };
  return { label: "Active", color: "#4F6B4A", dot: "#4F6B4A", edge: "#4F6B4A" };
}
