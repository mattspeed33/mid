"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  addMessage,
  createThread,
  deleteThread,
  updateThread,
} from "@/actions/inbox";
import { renderTemplateForThread, sendToThread } from "@/actions/email";
import {
  MESSAGE_DIRECTIONS,
  PLATFORMS,
  type EmailTemplate,
  type Message,
  type MessageDirection,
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
  const [, startTransition] = useTransition();
  const [toast, setToast] = useState<string | null>(null);
  const propName = new Map(properties.map((p) => [p.id, p.name]));

  function newThread() {
    startTransition(async () => {
      try {
        const t = await createThread();
        router.push(`/inbox?t=${t.id}`);
      } catch (e) {
        setToast("Couldn't start a conversation.");
        console.error(e);
      }
    });
  }

  return (
    <div className="flex h-screen">
      {/* thread list */}
      <aside className="flex w-80 shrink-0 flex-col border-r border-line">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h1 className="text-[15px] font-semibold text-ink">Inbox</h1>
          <button onClick={newThread} className="btn btn-secondary">
            New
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
                const active = selected?.thread.id === t.id;
                return (
                  <li key={t.id}>
                    <Link
                      href={`/inbox?t=${t.id}`}
                      className={`flex flex-col gap-0.5 border-b border-line/60 px-4 py-3 transition-colors ${
                        active ? "bg-selected" : "hover:bg-hover"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-medium text-ink">
                          {t.guest_name || "New conversation"}
                        </span>
                        {t.last_message_at && (
                          <span className="shrink-0 text-[11px] text-faint">
                            {formatRelative(t.last_message_at)}
                          </span>
                        )}
                      </div>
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

      {/* conversation */}
      <div className="flex min-w-0 flex-1 flex-col">
        {selected ? (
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
          <div className="flex flex-1 items-center justify-center text-[13px] text-muted">
            Select a conversation, or start a new one.
          </div>
        )}
      </div>

      <RecordToast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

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
  const [, startTransition] = useTransition();
  const [guest, setGuest] = useState(thread.guest_name ?? "");
  const [email, setEmail] = useState(thread.guest_email ?? "");
  const [body, setBody] = useState("");
  const [subject, setSubject] = useState("");
  const [direction, setDirection] = useState<MessageDirection>("received");
  const [armed, setArmed] = useState(false);

  // "Sent" with a guest email becomes a real outbound email; otherwise the
  // composer just logs the message.
  const emailMode = direction === "sent" && !!thread.guest_email;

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

  function send() {
    const text = body.trim();
    if (!text) return;
    const subj = subject.trim();
    setBody("");
    setSubject("");
    startTransition(async () => {
      try {
        if (emailMode) {
          const res = await sendToThread(
            thread.id,
            subj || `Message from your host`,
            text,
          );
          if (!res.ok) {
            setBody(text);
            setSubject(subj);
            onError(res.error || "Couldn't send the email.");
            return;
          }
        } else {
          await addMessage(thread.id, direction, text);
        }
        router.refresh();
      } catch (e) {
        setBody(text);
        setSubject(subj);
        onError("Couldn't send. Check your connection.");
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
        setDirection("sent");
      } else {
        onError("Couldn't load that template.");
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
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={() => patch({ guest_email: email.trim() || null })}
          placeholder="guest@email.com"
          className="mt-1 w-full bg-transparent text-[13px] text-muted outline-none placeholder:text-faint"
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
            No messages logged yet. Add the first below.
          </p>
        ) : (
          messages.map((m) => <Bubble key={m.id} message={m} />)
        )}
      </div>

      {/* composer */}
      <div className="border-t border-line px-5 py-3">
        <div className="mb-2 inline-flex rounded-sm border border-line p-0.5">
          {MESSAGE_DIRECTIONS.map((d) => (
            <button
              key={d}
              onClick={() => setDirection(d)}
              className={`rounded px-2.5 py-1 text-[12px] capitalize transition-colors ${
                direction === d
                  ? "bg-hover text-ink"
                  : "text-muted hover:text-ink"
              }`}
            >
              {d === "note" ? "Note" : d}
            </button>
          ))}
        </div>
        {emailMode && (
          <div className="mb-2 space-y-2">
            {templates.some((t) => t.enabled) && (
              <select
                value=""
                onChange={(e) => applyTemplate(e.target.value)}
                className={`${SELECT} w-full`}
              >
                <option value="">Insert a template…</option>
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
              className="w-full rounded-md border border-line bg-app px-3 py-1.5 text-[13px] text-ink outline-none transition-colors focus:border-accent"
            />
          </div>
        )}
        <div className="flex items-end gap-2">
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
            }}
            rows={2}
            placeholder={
              direction === "note"
                ? "Log an internal note…"
                : direction === "sent"
                  ? emailMode
                    ? "Write the email to the guest…"
                    : "What you sent the guest… (add an email above to send)"
                  : "What the guest said…"
            }
            className="min-h-[40px] flex-1 resize-y rounded-md border border-line bg-app px-3 py-2 text-[13px] leading-relaxed text-ink outline-none transition-colors focus:border-accent"
          />
          <button
            onClick={send}
            disabled={!body.trim()}
            className="btn btn-primary"
          >
            {emailMode ? "Send email" : "Add"}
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
        <div
          className={`mt-1 text-[11px] text-faint ${sent ? "text-right" : ""}`}
        >
          {sent ? "Sent" : "Received"} · {formatRelative(sent_at)}
        </div>
      </div>
    </div>
  );
}
