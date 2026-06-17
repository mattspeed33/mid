"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addMessage, deleteThread, updateThread } from "@/actions/inbox";
import {
  renderTemplateForReservation,
  renderTemplateForThread,
  sendToThread,
  startConversation,
} from "@/actions/email";
import {
  PLATFORMS,
  type EmailTemplate,
  type Message,
  type MessageThread,
  type Platform,
  type Property,
  type Reservation,
} from "@/lib/types";
import { formatRelative } from "@/lib/format";
import { RecordToast } from "@/components/record-view";

const SELECT =
  "h-8 rounded-sm border border-line-strong bg-surface px-2 text-[13px] text-ink shadow-card outline-none transition-colors hover:border-faint focus:border-accent";
const INPUT =
  "w-full rounded-md border border-line bg-app px-3 py-2 text-[13px] text-ink outline-none transition-colors focus:border-accent";

// Email-thread status mapped to the medianOS taxonomy (color + edge bar):
// unread = median orange (needs you), active = live green, archived = slate.
function threadStatus(t: MessageThread): {
  label: string;
  color: string;
  dot: string;
  edge: string;
} {
  if (t.archived)
    return { label: "Archived", color: "#9A968E", dot: "#C2BEB4", edge: "#D8D4CB" };
  if (t.unread)
    return { label: "Unread", color: "#C24A20", dot: "#FF6A3D", edge: "#FF6A3D" };
  return { label: "Active", color: "#4F6B4A", dot: "#4F6B4A", edge: "#4F6B4A" };
}

export function InboxView({
  threads,
  properties,
  reservations,
  templates,
  selected,
}: {
  threads: MessageThread[];
  properties: Property[];
  reservations: Reservation[];
  templates: EmailTemplate[];
  selected: { thread: MessageThread; messages: Message[] } | null;
}) {
  const router = useRouter();
  const [composing, setComposing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const propName = new Map(properties.map((p) => [p.id, p.name]));
  const open = threads.filter((t) => !t.archived).length;

  // J/K move the selected thread, E archives it (ignored while typing/composing).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (
        composing ||
        (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA"))
      )
        return;
      const ids = threads.map((t) => t.id);
      const i = selected ? ids.indexOf(selected.thread.id) : -1;
      if (e.key === "j" || e.key === "J") {
        e.preventDefault();
        const next = ids[Math.min(i + 1, ids.length - 1)];
        if (next) router.push(`/inbox?t=${next}`);
      } else if (e.key === "k" || e.key === "K") {
        e.preventDefault();
        const prev = ids[Math.max(i - 1, 0)];
        if (prev) router.push(`/inbox?t=${prev}`);
      } else if ((e.key === "e" || e.key === "E") && selected) {
        e.preventDefault();
        const t = selected.thread;
        updateThread(t.id, { archived: !t.archived })
          .then(() => {
            setToast(`Archived “${t.guest_name || t.guest_email || "thread"}”`);
            router.refresh();
          })
          .catch(() => setToast("Couldn't archive."));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [threads, selected, composing, router]);

  return (
    <div className="terra-fade flex h-screen">
      {/* THREAD LIST */}
      <section className="flex w-[380px] shrink-0 flex-col border-r border-line">
        <header className="px-[22px] pb-3.5 pt-[22px]">
          <div className="eyebrow flex items-center justify-between">
            <span>Nº 03 · Inbox</span>
            <span>{open} OPEN</span>
          </div>
          <div className="mt-2.5 flex items-center justify-between">
            <h1 className="font-serif text-[27px] font-semibold">Inbox</h1>
            <button onClick={() => setComposing(true)} className="btn btn-primary">
              New email
            </button>
          </div>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-[5px] overflow-y-auto px-3 pb-4">
          {threads.length === 0 ? (
            <p className="px-4 py-8 text-center text-[13px] text-muted">
              No conversations yet.
            </p>
          ) : (
            threads.map((t) => {
              const active = !composing && selected?.thread.id === t.id;
              const s = threadStatus(t);
              return (
                <Link
                  key={t.id}
                  href={`/inbox?t=${t.id}`}
                  onClick={() => {
                    setComposing(false);
                    if (t.unread) window.dispatchEvent(new Event("inbox:refresh"));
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
                    {t.last_message_at && (
                      <span className="ml-auto shrink-0 text-[12px] text-faint">
                        {formatRelative(t.last_message_at)}
                      </span>
                    )}
                  </div>
                  <div className="mt-[9px] truncate text-[14.5px] font-semibold text-ink">
                    {t.guest_name || t.guest_email || "New conversation"}
                  </div>
                  {t.subject && (
                    <div className="mt-0.5 truncate text-[13.5px] text-muted">
                      {t.subject}
                    </div>
                  )}
                  <div className="mt-2 text-[11.5px] font-semibold text-faint">
                    {t.channel}
                    {t.property_id ? ` · ${propName.get(t.property_id) ?? "Unit"}` : ""}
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
            onSent={(threadId) => {
              setComposing(false);
              router.push(`/inbox?t=${threadId}`);
            }}
          />
        ) : selected ? (
          <Conversation
            key={selected.thread.id}
            thread={selected.thread}
            messages={selected.messages}
            properties={properties}
            reservations={reservations}
            templates={templates}
            propName={propName}
            onError={setToast}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-[14px] text-muted">
            <p className="font-serif text-[19px] text-ink/80">
              Select a conversation.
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

/* ---------- an existing conversation (Terra reading pane) ---------- */

function Conversation({
  thread,
  messages,
  properties,
  reservations,
  templates,
  propName,
  onError,
}: {
  thread: MessageThread;
  messages: Message[];
  properties: Property[];
  reservations: Reservation[];
  templates: EmailTemplate[];
  propName: Map<string, string>;
  onError: (m: string) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [subject, setSubject] = useState(thread.subject ?? "");
  const [body, setBody] = useState("");
  const [noteMode, setNoteMode] = useState(false);
  const [armed, setArmed] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const canEmail = !!thread.guest_email;
  const s = threadStatus(thread);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  function patch(p: Parameters<typeof updateThread>[1]) {
    startTransition(async () => {
      try {
        await updateThread(thread.id, p);
        router.refresh();
      } catch (e) {
        onError("Couldn't update the conversation.");
        console.error(e);
      }
    });
  }

  function applyTemplate(id: string) {
    if (!id) return;
    startTransition(async () => {
      const r = await renderTemplateForThread(thread.id, id);
      if (r) {
        setSubject(r.subject);
        setBody(r.body);
        setNoteMode(false);
      } else onError("Couldn't load that template.");
    });
  }

  function send() {
    const text = body.trim();
    if (!text) return;
    setBody("");
    startTransition(async () => {
      try {
        if (noteMode) {
          await addMessage(thread.id, "note", text);
        } else {
          const res = await sendToThread(
            thread.id,
            subject.trim() || "Message from your host",
            text,
          );
          if (!res.ok) {
            setBody(text);
            onError(res.error || "Couldn't send the email.");
            return;
          }
        }
        router.refresh();
      } catch (e) {
        setBody(text);
        onError("Couldn't send. Check your connection.");
        console.error(e);
      }
    });
  }

  function remove() {
    startTransition(async () => {
      try {
        await deleteThread(thread.id);
        router.push("/inbox");
      } catch (e) {
        onError("Couldn't delete the conversation.");
        console.error(e);
      }
    });
  }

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
        <div className="eyebrow mb-3.5 flex items-center justify-between tracking-[0.08em]">
          <span>Plate · {thread.channel}</span>
          <span
            className="inline-flex items-center gap-[7px]"
            style={{ color: s.color }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ background: s.dot }}
            />
            {s.label}
          </span>
        </div>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <input
              value={thread.guest_name ?? ""}
              onChange={(e) => patch({ guest_name: e.target.value || null })}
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
              value={thread.guest_email ?? ""}
              onChange={(e) => patch({ guest_email: e.target.value || null })}
              placeholder="guest@email.com"
              className="mt-1 w-full bg-transparent text-[13.5px] text-faint outline-none placeholder:text-faint"
            />
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              onClick={() => patch({ archived: !thread.archived })}
              className="rounded-[9px] border border-line-strong bg-surface-2 px-3.5 py-2 text-[13px] font-semibold text-muted transition-colors hover:bg-line-strong hover:text-ink"
            >
              {thread.archived ? "Unarchive" : "Archive"}
            </button>
            {armed ? (
              <span className="inline-flex items-center gap-2">
                <button
                  onClick={remove}
                  className="rounded-[9px] px-3 py-2 text-[13px] font-semibold text-accent"
                  style={{ background: "#FBE7DE", border: "1px solid #F3D6C9" }}
                >
                  Confirm
                </button>
                <button
                  onClick={() => setArmed(false)}
                  className="text-[13px] text-muted hover:text-ink"
                >
                  Cancel
                </button>
              </span>
            ) : (
              <button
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
            value={thread.channel}
            onChange={(e) => patch({ channel: e.target.value as Platform })}
            className={chip}
          >
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select
            value={thread.property_id ?? ""}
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
            value={thread.reservation_id ?? ""}
            onChange={(e) => patch({ reservation_id: e.target.value || null })}
            className={chip}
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
          {thread.reservation_id && (
            <Link
              href={`/reservations/${thread.reservation_id}`}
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
          messages.map((m) => <Bubble key={m.id} message={m} guest={thread.guest_name} />)
        )}
        <div ref={bottomRef} />
      </div>

      {/* knowledge strip → leads carry the AI's knowledge; link to settings */}
      <div className="flex flex-wrap items-center gap-2.5 border-t border-line px-8 py-2.5 pl-12">
        <span className="eyebrow tracking-[0.06em]">Knowledge</span>
        <Link
          href="/settings"
          className="text-[12px] font-semibold text-accent hover:opacity-80"
        >
          Edit in Settings →
        </Link>
      </div>

      {/* composer */}
      <div
        className="border-t border-line py-4 pl-12 pr-8"
        style={{ background: "rgba(251,248,242,0.72)", backdropFilter: "blur(2px)" }}
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="flex gap-1 rounded-[11px] bg-surface-2 p-1">
            <button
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
          {!noteMode && templates.some((t) => t.enabled) && (
            <select
              value=""
              onChange={(e) => applyTemplate(e.target.value)}
              className={chip}
            >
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
        {!noteMode && !canEmail && (
          <p className="mb-2 text-[12px] text-muted">
            Add the guest&apos;s email above to send. (You can still log an
            internal note.)
          </p>
        )}
        <div className="relative">
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
            }}
            placeholder={
              noteMode
                ? "Write an internal note (only your team sees this)…"
                : "Write your reply… (⌘/Ctrl+Enter to send)"
            }
            className="h-[84px] w-full resize-none rounded-[14px] px-4 py-3.5 text-[14.5px] leading-relaxed text-ink outline-none transition-all focus:shadow-[0_0_0_3px_rgba(182,90,54,0.08)]"
            style={{
              background: noteMode ? "#FAFAF8" : "#fff",
              border: `1px solid ${noteMode ? "#D8D4CB" : "#D8D4CB"}`,
            }}
          />
          <button
            onClick={send}
            disabled={pending || !body.trim() || (!noteMode && !canEmail)}
            className="btn btn-primary absolute bottom-3 right-3"
          >
            {noteMode ? "Add note" : "Send"}
          </button>
        </div>
      </div>
    </>
  );
}

function Bubble({ message, guest }: { message: Message; guest: string | null }) {
  const { direction, body, sent_at } = message;
  if (direction === "note") {
    return (
      <div className="my-1.5 flex justify-center">
        <div
          className="inline-flex items-center gap-2 rounded-[999px] px-4 py-2 text-[13px] font-semibold"
          style={{ background: "#EEECE6", color: "#6B6A66", border: "1px solid #D8D4CB" }}
        >
          <span>✎</span> {body}
        </div>
      </div>
    );
  }
  const ai = direction === "sent";
  return (
    <div className={`flex ${ai ? "justify-end" : "justify-start"}`}>
      <div
        className="flex max-w-[600px] flex-col"
        style={{ alignItems: ai ? "flex-end" : "flex-start" }}
      >
        <div className="mb-1.5 px-0.5 text-[11.5px] font-semibold text-faint">
          {(ai ? "You" : guest || "Guest") + " · " + formatRelative(sent_at)}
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
          {body}
        </div>
      </div>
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
  onSent: (threadId: string) => void;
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
      const res = await startConversation({
        guestEmail: to.trim(),
        guestName: guestName.trim() || null,
        reservationId: reservationId || null,
        propertyId: reservation?.property_id ?? null,
        channel: reservation?.platform ?? "Direct",
        subject: subject.trim() || "(no subject)",
        body,
      });
      if (res.ok && res.threadId) onSent(res.threadId);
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
