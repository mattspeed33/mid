"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { updateLeadConversation, startLeadConversation } from "@/actions/leads";
import { renderTemplateForReservation } from "@/actions/email";
import { Conversation, leadStatus } from "@/components/conversation";
import { Badge, GradePill } from "@/components/status";
import { leadAutonomy } from "@/lib/lead-format";
import { gradeFromScore, type MatrixResult } from "@/lib/lead-matrix";
import {
  type EmailTemplate,
  type Lead,
  type LeadMessage,
  type Property,
  type Reservation,
} from "@/lib/types";
import { formatRelative } from "@/lib/format";
import { RecordToast } from "@/components/record-view";

const SELECT =
  "h-8 rounded-sm border border-line-strong bg-surface px-2 text-[13px] text-ink shadow-card outline-none transition-colors hover:border-faint focus:border-accent";
const INPUT =
  "w-full rounded-md border border-line bg-app px-3 py-2 text-[13px] text-ink outline-none transition-colors focus:border-accent";

// The inbox is the triage lens over the conversation spine (leads). It's a "reply
// now" queue — unread first, then most-recent — not a second messaging system. The
// reading pane is the shared <Conversation>, identical to the pipeline's.
export function InboxView({
  conversations,
  properties,
  reservations,
  templates,
  selected,
  matches,
}: {
  conversations: Lead[];
  properties: Property[];
  reservations: Reservation[];
  templates: EmailTemplate[];
  selected: { lead: Lead; messages: LeadMessage[] } | null;
  matches: Record<string, MatrixResult>;
}) {
  const router = useRouter();
  const [composing, setComposing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const propName = new Map(properties.map((p) => [p.id, p.name]));
  const open = conversations.length; // already excludes archived

  // J/K move the selected conversation, E archives it (ignored while typing).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (
        composing ||
        (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA"))
      )
        return;
      const ids = conversations.map((c) => c.id);
      const i = selected ? ids.indexOf(selected.lead.id) : -1;
      if (e.key === "j" || e.key === "J") {
        e.preventDefault();
        const next = ids[Math.min(i + 1, ids.length - 1)];
        if (next) router.push(`/inbox?c=${next}`);
      } else if (e.key === "k" || e.key === "K") {
        e.preventDefault();
        const prev = ids[Math.max(i - 1, 0)];
        if (prev) router.push(`/inbox?c=${prev}`);
      } else if ((e.key === "e" || e.key === "E") && selected) {
        e.preventDefault();
        const c = selected.lead;
        updateLeadConversation(c.id, { archived: !c.archived })
          .then(() => {
            setToast(`Archived “${c.guest_name || c.guest_email || "conversation"}”`);
            router.refresh();
          })
          .catch(() => setToast("Couldn't archive."));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [conversations, selected, composing, router]);

  return (
    <div className="terra-fade flex h-screen">
      {/* CONVERSATION LIST */}
      <section className="flex w-[380px] shrink-0 flex-col border-r border-line">
        <header className="px-[22px] pb-3.5 pt-[22px]">
          <div className="eyebrow flex items-center justify-between">
            <span>Nº 03 · Replies</span>
            <span>{open} OPEN</span>
          </div>
          <div className="mt-2.5 flex items-center justify-between">
            <h1 className="font-serif text-[27px] font-semibold">Replies</h1>
            <button onClick={() => setComposing(true)} className="btn btn-primary">
              New email
            </button>
          </div>
          <p className="mt-1.5 text-[12px] leading-snug text-faint">
            Your pipeline leads as a reply queue — unread first. Same conversations,
            the reply-now lens.
          </p>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-[5px] overflow-y-auto px-3 pb-4">
          {conversations.length === 0 ? (
            <p className="px-4 py-8 text-center text-[13px] text-muted">
              Nothing waiting on you — the AI has the replies handled.
            </p>
          ) : (
            conversations.map((c) => {
              const active = !composing && selected?.lead.id === c.id;
              const s = leadStatus(c);
              return (
                <Link
                  key={c.id}
                  href={`/inbox?c=${c.id}`}
                  onClick={() => {
                    setComposing(false);
                    if (c.unread) window.dispatchEvent(new Event("inbox:refresh"));
                  }}
                  className="relative rounded-xl py-[13px] pl-[18px] pr-3.5 transition-colors"
                  style={{
                    background: active ? "#fff" : "transparent",
                    boxShadow: active
                      ? "0 2px 10px -4px rgba(43,38,32,0.12), 0 0 0 1px #E4E2DC"
                      : "none",
                  }}
                >
                  <span
                    className="absolute bottom-2.5 left-0 top-2.5 w-[3px] rounded-[3px]"
                    style={{ background: s.edge }}
                  />
                  <div className="flex items-center gap-2">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ background: s.dot }}
                    />
                    <span
                      className="text-[11px] font-bold uppercase tracking-[0.04em]"
                      style={{ color: s.color }}
                    >
                      {s.label}
                    </span>
                    {c.last_activity_at && (
                      <span className="ml-auto shrink-0 text-[12px] text-faint">
                        {formatRelative(c.last_activity_at)}
                      </span>
                    )}
                  </div>
                  <div className="mt-[9px] truncate text-[14.5px] font-semibold text-ink">
                    {c.guest_name || c.guest_email || "New conversation"}
                  </div>
                  {c.subject && (
                    <div className="mt-0.5 truncate text-[13.5px] text-muted">
                      {c.subject}
                    </div>
                  )}
                  <div className="mt-2 flex items-center gap-2">
                    <span className="truncate text-[11.5px] font-semibold text-faint">
                      {c.source}
                      {c.property_id ? ` · ${propName.get(c.property_id) ?? "Unit"}` : ""}
                    </span>
                    {(() => {
                      const a = leadAutonomy(c);
                      const m = matches[c.id];
                      return (
                        <span className="ml-auto flex shrink-0 items-center gap-1.5">
                          {m && <GradePill grade={gradeFromScore(m.overall)} label="Fit" />}
                          <Badge tone={a.tone}>{a.label}</Badge>
                        </span>
                      );
                    })()}
                  </div>
                </Link>
              );
            })
          )}
        </div>
      </section>

      {/* READING PANE */}
      <section className="relative flex min-w-0 flex-1 flex-col">
        {composing ? (
          <ComposeNew
            reservations={reservations}
            templates={templates}
            propName={propName}
            onCancel={() => setComposing(false)}
            onError={setToast}
            onSent={(leadId) => {
              setComposing(false);
              router.push(`/inbox?c=${leadId}`);
            }}
          />
        ) : selected ? (
          <Conversation
            key={selected.lead.id}
            variant="inbox"
            lead={selected.lead}
            messages={selected.messages}
            properties={properties}
            reservations={reservations}
            templates={templates}
            onError={setToast}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-[14px] text-muted">
            <p className="font-serif text-[19px] text-ink/80">
              Pick a reply to handle.
            </p>
            <button onClick={() => setComposing(true)} className="btn btn-secondary">
              Compose a new email
            </button>
          </div>
        )}
      </section>

      <RecordToast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

/* ---------- compose a brand-new email ---------- */

function ComposeNew({
  reservations,
  templates,
  propName,
  onCancel,
  onError,
  onSent,
}: {
  reservations: Reservation[];
  templates: EmailTemplate[];
  propName: Map<string, string>;
  onCancel: () => void;
  onError: (m: string) => void;
  onSent: (leadId: string) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [reservationId, setReservationId] = useState("");
  const [to, setTo] = useState("");
  const [guestName, setGuestName] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");

  const reservation = reservations.find((r) => r.id === reservationId) ?? null;

  function pickReservation(id: string) {
    setReservationId(id);
    const r = reservations.find((x) => x.id === id);
    if (r) {
      if (r.guest_email) setTo(r.guest_email);
      if (r.guest_name) setGuestName(r.guest_name);
    }
  }

  function applyTemplate(id: string) {
    if (!id || !reservationId) return;
    startTransition(async () => {
      const r = await renderTemplateForReservation(reservationId, id);
      if (r) {
        setSubject(r.subject);
        setBody(r.body);
      } else onError("Couldn't load that template.");
    });
  }

  function send() {
    if (!to.trim() || !body.trim()) return;
    startTransition(async () => {
      const res = await startLeadConversation({
        guestEmail: to.trim(),
        guestName: guestName.trim() || null,
        reservationId: reservationId || null,
        propertyId: reservation?.property_id ?? null,
        source: reservation?.platform ?? "Direct",
        subject: subject.trim() || "(no subject)",
        body,
      });
      if (res.ok && res.leadId) onSent(res.leadId);
      else onError(res.error || "Couldn't send the email.");
    });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-line px-8 py-[18px]">
        <h2 className="font-serif text-[24px] font-semibold text-ink">New email</h2>
        <button
          onClick={onCancel}
          className="text-[13px] text-muted transition-colors hover:text-ink"
        >
          Cancel
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-8 py-5">
        <label className="block">
          <span className="mb-1 block text-[12px] text-muted">
            Link a reservation (optional — fills the guest in)
          </span>
          <select
            value={reservationId}
            onChange={(e) => pickReservation(e.target.value)}
            className={`${SELECT} w-full`}
          >
            <option value="">No reservation</option>
            {reservations.map((r) => (
              <option key={r.id} value={r.id}>
                {(r.guest_name || "Guest") +
                  " · " +
                  (propName.get(r.property_id) ?? "Unit")}
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-2">
          <input
            type="email"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="To — guest@email.com"
            className={INPUT}
          />
          <input
            value={guestName}
            onChange={(e) => setGuestName(e.target.value)}
            placeholder="Guest name"
            className={INPUT}
          />
        </div>
        {templates.some((t) => t.enabled) && (
          <select
            value=""
            onChange={(e) => applyTemplate(e.target.value)}
            disabled={!reservationId}
            className={`${SELECT} w-full disabled:opacity-50`}
          >
            <option value="">
              {reservationId
                ? "Insert a template…"
                : "Insert a template… (link a reservation first)"}
            </option>
            {templates
              .filter((t) => t.enabled)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
        )}
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Subject"
          className={INPUT}
        />
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={12}
          placeholder="Write your email…"
          className={`${INPUT} resize-y leading-relaxed`}
        />
      </div>
      <div className="border-t border-line px-8 py-3 text-right">
        <button
          onClick={send}
          disabled={pending || !to.trim() || !body.trim()}
          className="btn btn-primary"
        >
          {pending ? "Sending…" : "Send email"}
        </button>
      </div>
    </div>
  );
}
