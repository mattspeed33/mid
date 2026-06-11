"use client";

import { useRef, useState } from "react";
import {
  createTemplate,
  deleteTemplate,
  updateTemplate,
} from "@/actions/templates";
import {
  EMAIL_TEMPLATE_KINDS,
  type EmailTemplate,
  type EmailTemplateKind,
} from "@/lib/types";
import { EMAIL_VARIABLES, SAMPLE_CONTEXT, renderTemplate } from "@/lib/email-vars";
import { Pill } from "@/components/pill";
import { RecordToast } from "@/components/record-view";

const INPUT =
  "w-full rounded-md border border-line bg-app px-3 py-2 text-[13px] text-ink outline-none transition-colors focus:border-accent";

export function TemplatesManager({ initial }: { initial: EmailTemplate[] }) {
  const [items, setItems] = useState<EmailTemplate[]>(initial);
  const [selectedId, setSelectedId] = useState<string | null>(
    initial[0]?.id ?? null,
  );
  const [toast, setToast] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const selected = items.find((t) => t.id === selectedId) ?? null;

  function setField<K extends keyof EmailTemplate>(
    id: string,
    key: K,
    value: EmailTemplate[K],
  ) {
    setItems((xs) => xs.map((t) => (t.id === id ? { ...t, [key]: value } : t)));
  }

  async function persist(id: string, patch: Partial<EmailTemplate>) {
    try {
      await updateTemplate(id, patch);
    } catch (e) {
      setToast("Couldn't save the template.");
      console.error(e);
    }
  }

  async function add() {
    try {
      const t = await createTemplate();
      setItems((xs) => [...xs, t]);
      setSelectedId(t.id);
    } catch (e) {
      setToast("Couldn't create a template.");
      console.error(e);
    }
  }

  async function remove(id: string) {
    const prev = items;
    setItems((xs) => xs.filter((t) => t.id !== id));
    if (selectedId === id) setSelectedId(items.find((t) => t.id !== id)?.id ?? null);
    try {
      await deleteTemplate(id);
    } catch (e) {
      setItems(prev);
      setToast("Couldn't delete the template.");
      console.error(e);
    }
  }

  function insertVar(token: string) {
    if (!selected) return;
    const el = bodyRef.current;
    const ins = `{${token}}`;
    if (!el) {
      const next = selected.body + ins;
      setField(selected.id, "body", next);
      persist(selected.id, { body: next });
      return;
    }
    const start = el.selectionStart ?? selected.body.length;
    const end = el.selectionEnd ?? selected.body.length;
    const next = selected.body.slice(0, start) + ins + selected.body.slice(end);
    setField(selected.id, "body", next);
    persist(selected.id, { body: next });
    requestAnimationFrame(() => {
      el.focus();
      el.selectionStart = el.selectionEnd = start + ins.length;
    });
  }

  return (
    <div className="flex gap-4">
      {/* template list */}
      <div className="w-56 shrink-0">
        <button onClick={add} className="btn btn-secondary mb-2 w-full">
          + New template
        </button>
        {items.length === 0 ? (
          <p className="px-1 py-4 text-[13px] text-muted">No templates yet.</p>
        ) : (
          <ul className="space-y-1">
            {items.map((t) => (
              <li key={t.id}>
                <button
                  onClick={() => setSelectedId(t.id)}
                  className={`flex w-full flex-col items-start gap-1 rounded-md px-3 py-2 text-left transition-colors ${
                    selectedId === t.id ? "bg-selected" : "hover:bg-hover"
                  }`}
                >
                  <span className="truncate text-[13px] font-medium text-ink">
                    {t.name || "Untitled"}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Pill value={t.kind} />
                    {!t.enabled && (
                      <span className="text-[11px] text-faint">off</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* editor */}
      {selected ? (
        <div className="min-w-0 flex-1 space-y-4">
          <div className="card space-y-3 p-4">
            <div className="flex items-center gap-3">
              <input
                value={selected.name}
                onChange={(e) => setField(selected.id, "name", e.target.value)}
                onBlur={() => persist(selected.id, { name: selected.name })}
                placeholder="Template name"
                className="min-w-0 flex-1 bg-transparent text-[15px] font-semibold text-ink outline-none"
              />
              <select
                value={selected.kind}
                onChange={(e) => {
                  const kind = e.target.value as EmailTemplateKind;
                  setField(selected.id, "kind", kind);
                  persist(selected.id, { kind });
                }}
                className="h-8 rounded-sm border border-line-strong bg-surface px-2 text-[13px] text-ink shadow-card outline-none focus:border-accent"
              >
                {EMAIL_TEMPLATE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1.5 text-[12px] text-muted">
                <input
                  type="checkbox"
                  checked={selected.enabled}
                  onChange={(e) => {
                    setField(selected.id, "enabled", e.target.checked);
                    persist(selected.id, { enabled: e.target.checked });
                  }}
                  className="h-3.5 w-3.5 accent-[var(--color-accent)]"
                />
                Enabled
              </label>
            </div>
            <input
              value={selected.subject}
              onChange={(e) => setField(selected.id, "subject", e.target.value)}
              onBlur={() => persist(selected.id, { subject: selected.subject })}
              placeholder="Subject line"
              className={INPUT}
            />
            <textarea
              ref={bodyRef}
              value={selected.body}
              onChange={(e) => setField(selected.id, "body", e.target.value)}
              onBlur={() => persist(selected.id, { body: selected.body })}
              rows={12}
              placeholder="Write your message… use variables like {guest_name} and {property_wifi}."
              className={`${INPUT} resize-y leading-relaxed`}
            />
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
                Insert variable
              </div>
              <div className="flex flex-wrap gap-1.5">
                {EMAIL_VARIABLES.map((v) => (
                  <button
                    key={v.token}
                    onClick={() => insertVar(v.token)}
                    title={v.label}
                    className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[12px] text-muted transition-colors hover:bg-hover hover:text-ink"
                  >
                    {`{${v.token}}`}
                  </button>
                ))}
              </div>
            </div>
            <div className="pt-1">
              <button
                onClick={() => remove(selected.id)}
                className="text-[13px] text-expense transition-opacity hover:opacity-80"
              >
                Delete template
              </button>
            </div>
          </div>

          {/* live preview against sample data */}
          <div className="card p-4">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
              Preview (sample data)
            </div>
            <div className="text-[13px] font-medium text-ink">
              {renderTemplate(selected.subject, SAMPLE_CONTEXT) || (
                <span className="text-faint">No subject</span>
              )}
            </div>
            <div className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-muted">
              {renderTemplate(selected.body, SAMPLE_CONTEXT) || (
                <span className="text-faint">Empty body</span>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center py-16 text-[13px] text-muted">
          Create a template to get started.
        </div>
      )}

      <RecordToast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
