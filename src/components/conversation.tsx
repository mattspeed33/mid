"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  addLeadNote,
  addReservationNote,
  sendOperatorMessage,
  sendReservationMessage,
} from "@/actions/conversation";
import { deleteLead, updateLeadConversation } from "@/actions/leads";
import { renderTemplateForLead, renderTemplateForReservation } from "@/actions/email";
import { Badge } from "@/components/status";
import { TemplatePicker } from "@/components/template-picker";
import { leadAutonomy, replyChannels } from "@/lib/lead-format";
import { formatRelative } from "@/lib/format";
import {
  PLATFORMS,
  type EmailTemplate,
  type Lead,
  type LeadMessage,
  type Platform,
  type Property,
  type ReplyChannel,
  type Reservation,
} from "@/lib/types";

// The one conversation surface, shared by three lenses. The pipeline opens it for
// "move the deal" (rail handles stage/score/convert; this is just the transcript +
// composer). The inbox opens it for "reply now" (this also owns the editable
// header: guest, subject, channel, linked property/reservation, archive/delete).
// A reservation opens it for "talk to the guest I've already booked", without
// leaving the booking. Either way it's the SAME messages and the SAME composer —
// messaging belongs to the conversation, not to whichever list you arrived from.
export function Conversation(
  props:
    | {
        variant: "inbox" | "pipeline";
        lead: Lead;
        messages: LeadMessage[];
        templates?: EmailTemplate[];
        properties?: Property[];
        reservations?: Reservation[];
        onError?: (m: string) => void;
      }
    | {
        variant: "reservation";
        // Null until the operator sends something — a reservation you only look
        // at never mints a conversation row.
        lead: Lead | null;
        reservationId: string;
        guestName: string | null;
        guestEmail: string | null;
        messages: LeadMessage[];
        templates?: EmailTemplate[];
      },
) {
  if (props.variant === "reservation") {
    return (
      <ReservationConversation
        lead={props.lead}
        reservationId={props.reservationId}
        guestName={props.guestName}
        guestEmail={props.guestEmail}
        messages={props.messages}
        templates={props.templates ?? []}
      />
    );
  }
  if (props.variant === "inbox") {
    return (
      <InboxConversation
        lead={props.lead}
        messages={props.messages}
        templates={props.templates ?? []}
        properties={props.properties ?? []}
        reservations={props.reservations ?? []}
        onError={props.onError ?? (() => {})}
      />
    );
  }
  return (
    <PipelineConversation
      lead={props.lead}
      messages={props.messages}
      templates={props.templates ?? []}
    />
  );
}

/* ---------- the message + composer core (shared by all variants) ---------- */

// What the composer is writing to. A reservation may not have a conversation row
// yet — the send actions create one on the way through, so the operator never has
// to think about it.
type ComposerTarget =
  | { kind: "lead"; lead: Lead }
  | {
      kind: "reservation";
      reservationId: string;
      lead: Lead | null;
      guestEmail: string | null;
    };

function Composer({
  target,
  templates,
  onError,
  compact,
}: {
  target: ComposerTarget;
  templates: EmailTemplate[];
  onError: (m: string) => void;
  compact?: boolean; // pipeline card styling vs. inbox journal styling
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [body, setBody] = useState("");
  const [noteMode, setNoteMode] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const lead = target.lead;

  // Where a reply can actually go. A booking with no conversation row yet still
  // has the reservation's guest email, so the composer can offer it before the
  // lead exists.
  const channels = replyChannels(
    target.kind === "reservation"
      ? {
          ff_reply_to: lead?.ff_reply_to ?? null,
          // The booking's email counts even if the thread predates it. Prefer the
          // reservation's, which is the copy the operator can actually edit —
          // updateReservation syncs it onto the lead, but a thread last written
          // before that sync existed can still be holding a stale address.
          guest_email: target.guestEmail ?? lead?.guest_email ?? null,
          // Viewing from a reservation means booked, so email leads.
          reservation_id: target.reservationId,
        }
      : lead,
  );
  const [channel, setChannel] = useState<ReplyChannel | null>(null);
  // Default to the head of the list (Furnished Finder when the lead has it), but
  // never strand a stale pick if the lead changes underneath.
  const activeChannel =
    channels.find((c) => c.id === channel)?.id ?? channels[0]?.id ?? null;
  const canReply = channels.length > 0;
  const ffThreadUrl =
    lead?.ff_thread_url ||
    (lead?.external_id && /^https?:\/\//i.test(lead.external_id)
      ? lead.external_id
      : null);
  const enabledTemplates = templates.filter((t) => t.enabled);

  // Splice at the caret rather than overwrite: a template is usually the bones of
  // a message you're already part-way through, and clobbering what you typed to
  // get it would be its own bug. Same behavior as the variable chips in the
  // Automations template editor.
  function insertAtCaret(text: string) {
    const el = bodyRef.current;
    const at = el ? el.selectionStart : body.length;
    const before = body.slice(0, at);
    const after = body.slice(at);
    // Pad so two blocks don't run together, but not on an empty draft.
    const gap = (s: string, end: boolean) =>
      !s ? "" : (end ? s.endsWith("\n\n") : s.startsWith("\n\n"))
        ? ""
        : (end ? s.endsWith("\n") : s.startsWith("\n"))
          ? "\n"
          : "\n\n";
    const pre = gap(before, true);
    const post = gap(after, false);
    setBody(before + pre + text + post + after);
    const caret = (before + pre + text).length;
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(caret, caret);
    });
  }

  function applyTemplate(id: string) {
    if (!id) return;
    start(async () => {
      // Tokens resolve against whatever context exists: the lead once there's a
      // thread, the reservation itself before there is one.
      const r = target.lead
        ? await renderTemplateForLead(target.lead.id, id)
        : target.kind === "reservation"
          ? await renderTemplateForReservation(target.reservationId, id)
          : null;
      if (r) {
        setNoteMode(false);
        insertAtCaret(r.body);
      } else onError("Couldn't load that template.");
    });
  }

  function send() {
    const text = body.trim();
    if (!text) return;
    setBody("");
    start(async () => {
      try {
        const ch = activeChannel ?? undefined;
        const r =
          target.kind === "lead"
            ? noteMode
              ? await addLeadNote(target.lead.id, text)
              : await sendOperatorMessage(target.lead.id, text, ch)
            : noteMode
              ? await addReservationNote(target.reservationId, text)
              : await sendReservationMessage(target.reservationId, text, ch);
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

        {/* Where the reply goes. With two targets it's a choice the operator has
            to make — replying on Furnished Finder keeps the thread on-platform,
            replying by email doesn't. With one, it's still worth stating: the
            difference matters enough that guessing silently would be worse. */}
        {!noteMode && channels.length > 1 && (
          <div className="flex gap-1 rounded-[11px] bg-surface-2 p-1">
            {channels.map((c) => {
              const on = c.id === activeChannel;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setChannel(c.id)}
                  title={`Send to ${c.to}`}
                  aria-pressed={on}
                  className="rounded-lg px-3 py-[7px] text-[12.5px] font-semibold transition-colors"
                  style={
                    on
                      ? { background: "#fff", color: "#141312", boxShadow: "0 1px 3px rgba(43,38,32,0.1)" }
                      : { color: "#6B6A66" }
                  }
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        )}
        {!noteMode && channels.length === 1 && (
          <span className="text-[12px] text-faint" title={`Send to ${channels[0].to}`}>
            via {channels[0].label}
          </span>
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
            "Add the guest's email to send. (You can still log an internal note.)"
          )}
        </p>
      )}

      <div className="relative">
        <textarea
          ref={bodyRef}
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
              : "h-[124px] w-full resize-none rounded-[14px] px-4 pb-14 pt-3.5 text-[14.5px] leading-relaxed text-ink outline-none transition-all focus:shadow-[0_0_0_3px_rgba(182,90,54,0.08)]"
          }
          style={
            compact
              ? undefined
              : { background: noteMode ? "#FAFAF8" : "#fff", border: "1px solid #D8D4CB" }
          }
        />
        {/* Templates are guest-facing copy, so the picker sits out internal notes. */}
        {compact ? (
          <div className="mt-2 flex items-center justify-between gap-2">
            {!noteMode ? (
              <TemplatePicker
                templates={enabledTemplates}
                onPick={applyTemplate}
                disabled={pending}
              />
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={send}
              disabled={pending || !body.trim() || blockedReply}
              className="btn btn-primary disabled:opacity-50"
            >
              {noteMode ? "Add note" : "Send reply"}
            </button>
          </div>
        ) : (
          <>
            {!noteMode && (
              <div className="absolute bottom-3 left-3">
                <TemplatePicker
                  templates={enabledTemplates}
                  onPick={applyTemplate}
                  disabled={pending}
                />
              </div>
            )}
            <button
              type="button"
              onClick={send}
              disabled={pending || !body.trim() || blockedReply}
              className="btn btn-primary absolute bottom-3 right-3 disabled:opacity-50"
            >
              {noteMode ? "Add note" : "Send reply"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// Only the two channels the picker can produce get a byline marker. Rows from
// before it existed carry a legacy platform string, and labelling those would be
// claiming a delivery route we never actually chose.
const CHANNEL_LABEL: Record<string, string> = {
  furnished_finder: "Furnished Finder",
  email: "Email",
};

function Bubble({
  m,
  guestName,
  showChannel,
}: {
  m: LeadMessage;
  guestName: string | null;
  // True only when this conversation has more than one target — otherwise the
  // marker restates what the composer already says.
  showChannel?: boolean;
}) {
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
  const via = showChannel && m.posted_at ? CHANNEL_LABEL[m.channel] : undefined;
  return (
    <div className={`flex ${out ? "justify-end" : "justify-start"}`}>
      <div
        className="flex max-w-[600px] flex-col"
        style={{ alignItems: out ? "flex-end" : "flex-start" }}
      >
        <div className="mb-1.5 flex items-center gap-1.5 px-0.5 text-[11.5px] font-semibold text-faint">
          <span>{who}</span>
          <span>· {formatRelative(m.posted_at ?? m.created_at)}</span>
          {via && <span>· {via}</span>}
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
            <Bubble
              key={m.id}
              m={m}
              guestName={lead.guest_name}
              showChannel={replyChannels(lead).length > 1}
            />
          ))}
        </div>
      )}
      <div className="mt-4">
        <Composer
          target={{ kind: "lead", lead }}
          templates={templates}
          onError={setErr}
          compact
        />
      </div>
      {err && <p className="mt-2 text-[13px] text-expense">{err}</p>}
    </section>
  );
}

/* ---------- reservation lens: transcript + composer inside a record tab ---------- */

// Lives in the reservation's Messages tab. No card chrome — the tab panel is
// already the frame — and no header, since the rail beside it already says who
// this guest is and which property they're in.
function ReservationConversation({
  lead,
  reservationId,
  guestName,
  guestEmail,
  messages,
  templates,
}: {
  lead: Lead | null;
  reservationId: string;
  guestName: string | null;
  guestEmail: string | null;
  messages: LeadMessage[];
  templates: EmailTemplate[];
}) {
  const [err, setErr] = useState<string | null>(null);
  const who = lead?.guest_name ?? guestName;
  const scrollRef = useRef<HTMLDivElement>(null);

  // Pin to the newest message. Setting scrollTop on the transcript itself (rather
  // than scrollIntoView) keeps the jump inside this box — the page must not move.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const pin = () => {
      el.scrollTop = el.scrollHeight;
    };
    // Already on screen (a message was just sent): pin now.
    if (el.clientHeight > 0) {
      pin();
      return;
    }
    // Otherwise the tab panel is still [hidden], so the box has no height and
    // there is nothing to scroll yet. ResizeObserver is no help — it fires
    // nothing when an element leaves display:none — so watch the panel's hidden
    // attribute and pin the moment the tab is opened.
    const panel = el.closest("[role=tabpanel]");
    if (!panel) return;
    const mo = new MutationObserver(() => {
      if (!panel.hasAttribute("hidden")) {
        pin();
        mo.disconnect();
      }
    });
    mo.observe(panel, { attributes: true, attributeFilter: ["hidden"] });
    return () => mo.disconnect();
  }, [messages.length]);

  // The tab is a fixed-height box: transcript scrolls, composer stays put. The
  // offset clears the record top bar, tab strip and section heading above it, so
  // the composer sits inside the window however long the thread gets.
  return (
    <div className="flex h-[calc(100dvh-15rem)] min-h-[360px] flex-col">
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto pr-1">
        {messages.length === 0 ? (
          <p className="text-[13px] leading-relaxed text-faint">
            No messages yet.{" "}
            {guestEmail
              ? `Sending here starts a conversation with ${who || "the guest"}.`
              : "Add a guest email on this reservation to send — you can still log an internal note."}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {messages.map((m) => (
              <Bubble
                key={m.id}
                m={m}
                guestName={who}
                showChannel={replyChannels(lead).length > 1}
              />
            ))}
          </div>
        )}
      </div>

      <div className="mt-4 shrink-0 border-t border-line pt-4">
        <Composer
          target={{ kind: "reservation", reservationId, lead, guestEmail }}
          templates={templates}
          onError={setErr}
          compact
        />
        {err && <p className="mt-2 text-[13px] text-expense">{err}</p>}
        {lead && (
          <p className="mt-3 text-[12px] text-faint">
            <Link href={`/inbox?c=${lead.id}`} className="hover:text-ink hover:underline">
              Open in Replies →
            </Link>
          </p>
        )}
      </div>
    </div>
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
          messages.map((m) => (
            <Bubble
              key={m.id}
              m={m}
              guestName={lead.guest_name}
              showChannel={replyChannels(lead).length > 1}
            />
          ))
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

      {/* composer — above the transcript's z-[1] so the template popover, which
          opens upward over the last messages, isn't painted behind them */}
      <div
        className="relative z-[2] border-t border-line py-4 pl-12 pr-8"
        style={{ background: "rgba(251,248,242,0.72)", backdropFilter: "blur(2px)" }}
      >
        <Composer target={{ kind: "lead", lead }} templates={templates} onError={onError} />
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
