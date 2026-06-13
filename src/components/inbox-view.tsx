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
import { platformColor } from "@/components/platform-badge";
import { RecordToast } from "@/components/record-view";

const SELECT =
  "h-8 rounded-sm border border-line-strong bg-surface px-2 text-[13px] text-ink shadow-card outline-none transition-colors hover:border-faint focus:border-accent";
const INPUT =
  "w-full rounded-md border border-line bg-app px-3 py-2 text-[13px] text-ink outline-none transition-colors focus:border-accent";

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

  return (
    <div className="flex h-screen">
      <aside className="flex w-80 shrink-0 flex-col border-r border-line">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h1 className="text-[15px] font-semibold text-ink">Inbox</h1>
          <button
            onClick={() => setComposing(true)}
            className="btn btn-primary"
          >
            New email
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {threads.length === 0 ? (
            <p className="px-4 py-8 text-center text-[13px] text-muted">
              No conversations yet.
            </p>
          ) : (
            <ul>
              {threads.map((t) => {
                const active = !composing && selected?.thread.id === t.id;
                const unread = t.unread && !active;
                return (
                  <li key={t.id}>
                    <Link
                      href={`/inbox?t=${t.id}`}
                      onClick={() => {
                        setComposing(false);
                        // Opening a thread clears its unread flag server-side;
                        // nudge the sidebar badge to recount near-instantly.
                        if (t.unread)
                          window.dispatchEvent(new Event("inbox:refresh"));
                      }}
                      className={`flex flex-col gap-0.5 border-b border-line/60 px-4 py-3 transition-colors ${
                        active ? "bg-selected" : "hover:bg-hover"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`flex min-w-0 items-center gap-1.5 truncate text-[13px] text-ink ${
                            unread ? "font-semibold" : "font-medium"
                          }`}
                        >
                          {unread && (
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                              aria-label="Unread"
                            />
                          )}
                          <span className="truncate">
                            {t.guest_name || t.guest_email || "New conversation"}
                          </span>
                        </span>
                        {t.last_message_at && (
                          <span
                            className={`shrink-0 text-[11px] ${
                              unread ? "font-medium text-accent-strong" : "text-faint"
                            }`}
                          >
                            {formatRelative(t.last_message_at)}
                          </span>
                        )}
                      </div>
                      {t.subject && (
                        <span className="truncate text-[12px] text-ink/70">
                          {t.subject}
                        </span>
                      )}
                      <span className="flex items-center gap-1.5 text-[12px] text-muted">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: platformColor(t.channel) }}
                        />
                        {t.channel}
                        {t.property_id && (
                          <span className="truncate">
                            · {propName.get(t.property_id) ?? "Unit"}
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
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
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-[13px] text-muted">
            <p>No conversation selected.</p>
            <button
              onClick={() => setComposing(true)}
              className="btn btn-secondary"
            >
              Compose a new email
            </button>
          </div>
        )}
      </div>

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
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <h2 className="text-[15px] font-semibold text-ink">New email</h2>
        <button
          onClick={onCancel}
          className="text-[13px] text-muted transition-colors hover:text-ink"
        >
          Cancel
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-5">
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
      <div className="border-t border-line px-5 py-3 text-right">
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

/* ---------- an existing conversation ---------- */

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
  const [guest, setGuest] = useState(thread.guest_name ?? "");
  const [email, setEmail] = useState(thread.guest_email ?? "");
  const [subject, setSubject] = useState(thread.subject ?? "");
  const [body, setBody] = useState("");
  const [noteMode, setNoteMode] = useState(false);
  const [armed, setArmed] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const canEmail = !!thread.guest_email;

  // Keep the newest message in view: on thread open and whenever a message is
  // added (after send/refresh). Instant jump — no scroll choreography.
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

  return (
    <>
      {/* header */}
      <div className="border-b border-line px-5 py-3">
        <div className="flex items-center justify-between gap-3">
          <input
            value={guest}
            onChange={(e) => setGuest(e.target.value)}
            onBlur={() => patch({ guest_name: guest.trim() || null })}
            placeholder="Guest name"
            className="min-w-0 flex-1 bg-transparent text-[15px] font-semibold text-ink outline-none placeholder:text-faint"
          />
          <div className="flex shrink-0 items-center gap-3 text-[12px]">
            <button
              onClick={() => patch({ archived: !thread.archived })}
              className="text-muted transition-colors hover:text-ink"
            >
              {thread.archived ? "Unarchive" : "Archive"}
            </button>
            {armed ? (
              <span className="inline-flex items-center gap-1.5">
                <button
                  onClick={remove}
                  className="font-medium text-expense hover:opacity-80"
                >
                  Delete
                </button>
                <button
                  onClick={() => setArmed(false)}
                  className="text-muted hover:text-ink"
                >
                  Cancel
                </button>
              </span>
            ) : (
              <button
                onClick={() => setArmed(true)}
                className="text-muted transition-colors hover:text-expense"
              >
                Delete
              </button>
            )}
          </div>
        </div>
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          onBlur={() => patch({ subject: subject.trim() || null })}
          placeholder="Subject"
          className="mt-0.5 w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-faint"
        />
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={() => patch({ guest_email: email.trim() || null })}
          placeholder="guest@email.com"
          className="mt-0.5 w-full bg-transparent text-[13px] text-muted outline-none placeholder:text-faint"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select
            value={thread.channel}
            onChange={(e) => patch({ channel: e.target.value as Platform })}
            className={SELECT}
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
            className={SELECT}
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
            className={SELECT}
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
              className="text-[12px] text-accent hover:opacity-80"
            >
              Open reservation →
            </Link>
          )}
        </div>
      </div>

      {/* messages */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-5">
        {messages.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-muted">
            No messages yet. Write a reply below to start the conversation.
          </p>
        ) : (
          messages.map((m) => <Bubble key={m.id} message={m} />)
        )}
        <div ref={bottomRef} />
      </div>

      {/* composer — email-first */}
      <div className="border-t border-line px-5 py-3">
        <div className="mb-2 flex items-center justify-between">
          <div className="inline-flex rounded-sm border border-line p-0.5">
            <button
              onClick={() => setNoteMode(false)}
              className={`rounded px-2.5 py-1 text-[12px] transition-colors ${
                !noteMode ? "bg-hover text-ink" : "text-muted hover:text-ink"
              }`}
            >
              Reply
            </button>
            <button
              onClick={() => setNoteMode(true)}
              className={`rounded px-2.5 py-1 text-[12px] transition-colors ${
                noteMode ? "bg-hover text-ink" : "text-muted hover:text-ink"
              }`}
            >
              Internal note
            </button>
          </div>
          {!noteMode && templates.some((t) => t.enabled) && (
            <select
              value=""
              onChange={(e) => applyTemplate(e.target.value)}
              className={SELECT}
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
        <div className="flex items-end gap-2">
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
            }}
            rows={3}
            placeholder={
              noteMode
                ? "Log an internal note (not sent to the guest)…"
                : "Write your reply… (⌘/Ctrl+Enter to send)"
            }
            className="min-h-[44px] flex-1 resize-y rounded-md border border-line bg-app px-3 py-2 text-[13px] leading-relaxed text-ink outline-none transition-colors focus:border-accent"
          />
          <button
            onClick={send}
            disabled={pending || !body.trim() || (!noteMode && !canEmail)}
            className="btn btn-primary"
          >
            {noteMode ? "Add note" : "Send"}
          </button>
        </div>
      </div>
    </>
  );
}

function Bubble({ message }: { message: Message }) {
  const { direction, body, sent_at } = message;
  if (direction === "note") {
    return (
      <div className="mx-auto max-w-[80%] rounded-md bg-surface-2 px-3 py-2 text-center text-[12px] text-muted">
        <span className="font-medium">Note</span> · {body}
        <div className="mt-0.5 text-[11px] text-faint">
          {formatRelative(sent_at)}
        </div>
      </div>
    );
  }
  const sent = direction === "sent";
  return (
    <div className={`flex ${sent ? "justify-end" : "justify-start"}`}>
      <div className="max-w-[75%]">
        <div
          className={`whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed ${
            sent
              ? "rounded-br-sm bg-accent text-white"
              : "rounded-bl-sm border border-line bg-surface text-ink"
          }`}
        >
          {body}
        </div>
        <div className={`mt-1 text-[11px] text-faint ${sent ? "text-right" : ""}`}>
          {sent ? "Sent" : "Received"} · {formatRelative(sent_at)}
        </div>
      </div>
    </div>
  );
}
