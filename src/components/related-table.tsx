"use client";

// Generic inline-editable related list for the property Home tab. `Collection`
// owns one collection's state (rows + toast + open) and wires create/update/
// delete to server actions optimistically; `RelatedTable` renders the rows with
// compact click-to-edit cells. Same interaction grammar as the record fields:
// click → edit, Enter/blur commit, Esc cancel, failures revert + toast.

import { useState, type ReactNode } from "react";
import { formatDate, formatMoney } from "@/lib/format";
import { Pill } from "@/components/pill";
import { RelatedSection } from "@/components/related-section";

export type ColType =
  | "text"
  | "money"
  | "date"
  | "select"
  | "pill"
  | "bool"
  | "url";

export interface Col<T> {
  key: keyof T & string;
  label: string;
  type: ColType;
  options?: readonly string[];
  mono?: boolean;
  align?: "right";
  width?: string;
  // render a free-text value as a soft tinted pill (still edited as text)
  pill?: boolean;
}

type Row = { id: string };

export function Collection<T extends Row>({
  icon,
  title,
  defaultOpen = false,
  initial,
  columns,
  labelKey,
  empty,
  create,
  update,
  remove,
  onError,
}: {
  icon: ReactNode;
  title: string;
  defaultOpen?: boolean;
  initial: T[];
  columns: Col<T>[];
  labelKey: keyof T & string;
  empty: string;
  create: () => Promise<T>;
  update: (id: string, patch: Partial<T>) => Promise<unknown>;
  remove: (id: string, label?: string) => Promise<unknown>;
  onError: (message: string) => void;
}) {
  const [rows, setRows] = useState<T[]>(initial);
  const [open, setOpen] = useState(defaultOpen);
  const [creating, setCreating] = useState(false);
  const [autoEditId, setAutoEditId] = useState<string | null>(null);

  async function add() {
    if (creating) return; // guard against rapid double-clicks
    setOpen(true);
    setCreating(true);
    try {
      const created = await create();
      setRows((rs) => [...rs, created]);
      setAutoEditId(created.id); // new row opens its first text cell for typing
    } catch (e) {
      onError(`Couldn't add to ${title}. Check your connection.`);
      console.error(e);
    } finally {
      setCreating(false);
    }
  }

  async function commit(
    id: string,
    key: keyof T & string,
    value: unknown,
  ): Promise<boolean> {
    const prev = rows;
    // Skip no-op edits (open a cell, blur unchanged) so they don't write to the
    // DB, spam the activity log, or flash a false "saved".
    const current = prev.find((r) => r.id === id);
    if (current && current[key] === value) return false;
    setRows((rs) =>
      rs.map((r) => (r.id === id ? { ...r, [key]: value } : r)),
    );
    try {
      await update(id, { [key]: value } as Partial<T>);
      return true;
    } catch (e) {
      setRows(prev);
      onError(`Couldn't save ${title}. Check your connection.`);
      console.error(e);
      return false;
    }
  }

  async function del(row: T) {
    const prev = rows;
    setRows((rs) => rs.filter((r) => r.id !== row.id));
    try {
      const label = (row[labelKey] as string) || undefined;
      await remove(row.id, label);
    } catch (e) {
      setRows(prev);
      onError(`Couldn't delete from ${title}. Check your connection.`);
      console.error(e);
    }
  }

  return (
    <RelatedSection
      icon={icon}
      title={title}
      count={rows.length}
      open={open}
      onToggle={() => setOpen((o) => !o)}
      onAdd={add}
    >
      <RelatedTable
        rows={rows}
        columns={columns}
        empty={empty}
        autoEditId={autoEditId}
        onCommit={commit}
        onDelete={del}
        onAdd={add}
      />
    </RelatedSection>
  );
}

function RelatedTable<T extends Row>({
  rows,
  columns,
  empty,
  autoEditId,
  onCommit,
  onDelete,
  onAdd,
}: {
  rows: T[];
  columns: Col<T>[];
  empty: string;
  autoEditId: string | null;
  onCommit: (id: string, key: keyof T & string, value: unknown) => Promise<boolean>;
  onDelete: (row: T) => void;
  onAdd: () => void;
}) {
  const [flash, setFlash] = useState<string | null>(null);
  // First text-like column — the one a freshly added row should open for typing.
  const firstEditIdx = Math.max(
    0,
    columns.findIndex(
      (c) => c.type !== "pill" && c.type !== "select" && c.type !== "bool",
    ),
  );

  async function handleCommit(
    rowId: string,
    key: keyof T & string,
    value: unknown,
  ) {
    const ok = await onCommit(rowId, key, value);
    if (ok) {
      const cellKey = `${rowId}:${key}`;
      setFlash(cellKey);
      setTimeout(() => setFlash((f) => (f === cellKey ? null : f)), 700);
    }
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-line py-8 text-center">
        <p className="text-[13px] text-muted">{empty}</p>
        <button
          onClick={onAdd}
          className="mt-1 text-[13px] text-accent transition-opacity hover:opacity-80"
        >
          + Add the first one
        </button>
      </div>
    );
  }

  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-muted">
            {columns.map((c, i) => (
              <th
                key={c.key}
                className={`px-2 py-1.5 font-medium ${c.align === "right" ? "text-right" : ""} ${
                  i === 0 ? "sticky left-0 z-10 bg-surface" : ""
                }`}
                style={c.width ? { width: c.width } : undefined}
              >
                {c.label}
              </th>
            ))}
            <th className="w-8 px-2 py-1.5" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              className="group border-b border-line/60 last:border-0 hover:bg-hover/50"
            >
              {columns.map((c, i) => {
                const lit = flash === `${row.id}:${c.key}`;
                return (
                  <td
                    key={c.key}
                    className={`px-2 py-1 align-middle transition-colors duration-500 ${
                      c.align === "right" ? "text-right" : ""
                    } ${i === 0 ? "sticky left-0 z-10 bg-surface group-hover:bg-hover/50" : ""} ${
                      lit ? "bg-income/10" : ""
                    }`}
                  >
                    <Cell
                      type={c.type}
                      value={row[c.key]}
                      options={c.options}
                      mono={c.mono}
                      pill={c.pill}
                      autoEdit={row.id === autoEditId && i === firstEditIdx}
                      onCommit={(v) => handleCommit(row.id, c.key, v)}
                    />
                  </td>
                );
              })}
              <td className="px-2 py-1 text-right">
                <DeleteCell onDelete={() => onDelete(row)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- per-row delete (two-step inline) ---------- */

function DeleteCell({ onDelete }: { onDelete: () => void }) {
  const [armed, setArmed] = useState(false);
  if (armed) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[12px]">
        <button
          onClick={onDelete}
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
    );
  }
  return (
    <button
      onClick={() => setArmed(true)}
      aria-label="Delete row"
      className="rounded p-1 text-faint opacity-0 transition-opacity hover:bg-hover hover:text-expense focus-visible:opacity-100 group-hover:opacity-100 [@media(pointer:coarse)]:opacity-60"
    >
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden>
        <path
          d="M3 4.5h10M6.5 4.5V3.5a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v1M5 4.5l.5 8a1 1 0 0 0 1 .9h3a1 1 0 0 0 1-.9l.5-8"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/* ---------- cells ---------- */

const CELL_INPUT =
  "field-touch w-full rounded border border-accent bg-app px-1.5 py-1 text-[13px] text-ink outline-none";

function Cell({
  type,
  value,
  options,
  mono,
  pill,
  autoEdit,
  onCommit,
}: {
  type: ColType;
  value: unknown;
  options?: readonly string[];
  mono?: boolean;
  pill?: boolean;
  autoEdit?: boolean;
  onCommit: (v: unknown) => void;
}) {
  if (type === "bool") {
    return (
      <input
        type="checkbox"
        checked={Boolean(value)}
        onChange={(e) => onCommit(e.target.checked)}
        className="h-3.5 w-3.5 accent-[var(--color-accent)]"
      />
    );
  }
  if (type === "select" || type === "pill") {
    return (
      <SelectCell
        value={(value as string) ?? ""}
        options={options ?? []}
        pill={type === "pill"}
        onCommit={onCommit}
      />
    );
  }
  if (type === "money") {
    return (
      <MoneyCell
        value={value as number | null}
        autoEdit={autoEdit}
        onCommit={onCommit}
      />
    );
  }
  if (type === "date") {
    return (
      <DateCell
        value={(value as string) ?? ""}
        autoEdit={autoEdit}
        onCommit={onCommit}
      />
    );
  }
  // text / url
  return (
    <TextCell
      value={(value as string) ?? ""}
      mono={mono}
      url={type === "url"}
      pill={pill}
      autoEdit={autoEdit}
      onCommit={onCommit}
    />
  );
}

function TextCell({
  value,
  mono,
  url,
  pill,
  autoEdit,
  onCommit,
}: {
  value: string;
  mono?: boolean;
  url?: boolean;
  pill?: boolean;
  autoEdit?: boolean;
  onCommit: (v: string | null) => void;
}) {
  const [editing, setEditing] = useState(Boolean(autoEdit));
  const [draft, setDraft] = useState(value);
  if (editing) {
    return (
      <input
        autoFocus
        maxLength={500}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false);
          onCommit(draft.trim() || null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setDraft(value);
            setEditing(false);
          }
        }}
        className={`${CELL_INPUT} ${mono ? "font-mono" : ""}`}
      />
    );
  }
  return (
    <button
      onClick={() => {
        setDraft(value);
        setEditing(true);
      }}
      className={`field-touch flex w-full cursor-text items-center gap-1 rounded px-1.5 py-1 text-left transition-colors hover:bg-hover ${
        mono ? "font-mono" : ""
      } ${value ? "text-ink" : "text-faint"}`}
    >
      {pill && value ? (
        <Pill value={value} />
      ) : (
        <span className="truncate">{value || "—"}</span>
      )}
      {url && value && (
        <a
          href={value.startsWith("http") ? value : `https://${value}`}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
          aria-label="Open link"
          className="shrink-0 text-faint hover:text-accent"
        >
          <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" aria-hidden>
            <path
              d="M6 3.5h6.5V10M12.5 3.5 6 10M3.5 6v6.5H10"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </a>
      )}
    </button>
  );
}

function MoneyCell({
  value,
  autoEdit,
  onCommit,
}: {
  value: number | null;
  autoEdit?: boolean;
  onCommit: (v: number | null) => void;
}) {
  const [editing, setEditing] = useState(Boolean(autoEdit));
  const [draft, setDraft] = useState(value?.toString() ?? "");
  if (editing) {
    return (
      <input
        autoFocus
        inputMode="decimal"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false);
          const n = parseFloat(draft.replace(/[$,\s]/g, ""));
          onCommit(Number.isFinite(n) ? n : null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setDraft(value?.toString() ?? "");
            setEditing(false);
          }
        }}
        className={`${CELL_INPUT} text-right tabular-nums`}
      />
    );
  }
  return (
    <button
      onClick={() => {
        setDraft(value?.toString() ?? "");
        setEditing(true);
      }}
      className={`field-touch w-full cursor-text rounded px-1.5 py-1 text-right tabular-nums transition-colors hover:bg-hover ${
        value != null ? "text-ink" : "text-faint"
      }`}
    >
      {value != null ? formatMoney(value) : "—"}
    </button>
  );
}

function DateCell({
  value,
  autoEdit,
  onCommit,
}: {
  value: string;
  autoEdit?: boolean;
  onCommit: (v: string | null) => void;
}) {
  const [editing, setEditing] = useState(Boolean(autoEdit));
  if (editing) {
    return (
      <input
        type="date"
        autoFocus
        defaultValue={value}
        onBlur={(e) => {
          setEditing(false);
          onCommit(e.target.value || null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setEditing(false);
        }}
        className={`${CELL_INPUT} tabular-nums`}
      />
    );
  }
  return (
    <button
      onClick={() => setEditing(true)}
      className={`field-touch w-full cursor-text rounded px-1.5 py-1 text-left tabular-nums transition-colors hover:bg-hover ${
        value ? "text-ink" : "text-faint"
      }`}
    >
      {value ? formatDate(value) : "—"}
    </button>
  );
}

function SelectCell({
  value,
  options,
  pill,
  onCommit,
}: {
  value: string;
  options: readonly string[];
  pill?: boolean;
  onCommit: (v: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <select
        autoFocus
        defaultValue={value}
        onChange={(e) => {
          onCommit(e.target.value);
          setEditing(false);
        }}
        onBlur={() => setEditing(false)}
        className={`${CELL_INPUT}`}
      >
        {!options.includes(value) && <option value={value}>{value || "—"}</option>}
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }
  return (
    <button
      onClick={() => setEditing(true)}
      className="field-touch flex w-full items-center rounded px-1.5 py-1 text-left transition-colors hover:bg-hover"
    >
      {pill ? (
        <Pill value={value} />
      ) : (
        <span className={value ? "text-ink" : "text-faint"}>
          {value || "—"}
        </span>
      )}
    </button>
  );
}
