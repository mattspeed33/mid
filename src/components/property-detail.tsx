"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteProperty, updateProperty } from "@/actions/properties";
import {
  ENTITIES,
  PROPERTY_STATUSES,
  STRATEGIES,
  type Property,
  type PropertyInput,
} from "@/lib/types";
import { formatMoney } from "@/lib/format";

export function PropertyDetail({ property }: { property: Property }) {
  const router = useRouter();
  const [p, setP] = useState(property);
  const [, startTransition] = useTransition();
  const [saving, setSaving] = useState<keyof PropertyInput | null>(null);

  async function save<K extends keyof PropertyInput>(
    key: K,
    value: PropertyInput[K],
  ) {
    if (p[key] === value) return;
    setSaving(key);
    const next = { ...p, [key]: value };
    setP(next); // optimistic
    try {
      await updateProperty(p.id, { [key]: value } as Partial<PropertyInput>);
    } catch (e) {
      setP(p); // revert on failure
      console.error(e);
    } finally {
      setSaving(null);
    }
  }

  function remove() {
    if (!confirm(`Delete "${p.name}"? This cannot be undone.`)) return;
    startTransition(async () => {
      await deleteProperty(p.id);
      router.push("/properties");
    });
  }

  return (
    <div className="mx-auto max-w-3xl px-8 py-8">
      <button
        onClick={() => router.push("/properties")}
        className="mb-5 text-[13px] text-muted transition-colors hover:text-ink"
      >
        ← Properties
      </button>

      <EditableHeading
        value={p.name}
        onSave={(v) => save("name", v || "Untitled property")}
      />

      {/* Overview */}
      <Section>
        <SelectRow
          label="Entity"
          value={p.entity}
          options={ENTITIES}
          onSave={(v) => save("entity", v)}
        />
        <SelectRow
          label="Strategy"
          value={p.strategy}
          options={STRATEGIES}
          onSave={(v) => save("strategy", v)}
        />
        <SelectRow
          label="Status"
          value={p.status}
          options={PROPERTY_STATUSES}
          onSave={(v) => save("status", v)}
        />
        <TextRow
          label="Address"
          value={p.address}
          busy={saving === "address"}
          onSave={(v) => save("address", v)}
        />
      </Section>

      {/* Access — operational details */}
      <Section title="Access">
        <TextRow
          label="WiFi network"
          value={p.wifi_network}
          busy={saving === "wifi_network"}
          onSave={(v) => save("wifi_network", v)}
        />
        <TextRow
          label="WiFi password"
          value={p.wifi_password}
          busy={saving === "wifi_password"}
          mono
          onSave={(v) => save("wifi_password", v)}
        />
        <TextRow
          label="Lockbox code"
          value={p.lockbox_code}
          busy={saving === "lockbox_code"}
          mono
          onSave={(v) => save("lockbox_code", v)}
        />
        <TextRow
          label="Air filter size"
          value={p.air_filter_size}
          busy={saving === "air_filter_size"}
          onSave={(v) => save("air_filter_size", v)}
        />
      </Section>

      {/* Financials */}
      <Section title="Financials">
        <MoneyRow
          label="Monthly rent"
          value={p.monthly_rent}
          busy={saving === "monthly_rent"}
          onSave={(v) => save("monthly_rent", v)}
        />
        <MoneyRow
          label="Mortgage payment"
          value={p.mortgage_payment}
          busy={saving === "mortgage_payment"}
          onSave={(v) => save("mortgage_payment", v)}
        />
      </Section>

      {/* Notes */}
      <Section title="Notes">
        <NotesRow value={p.notes} onSave={(v) => save("notes", v)} />
      </Section>

      <div className="mt-12 border-t border-line pt-5">
        <button
          onClick={remove}
          className="text-[13px] text-expense transition-opacity hover:opacity-80"
        >
          Delete property
        </button>
      </div>
    </div>
  );
}

/* ---------- layout primitives ---------- */

function Section({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-9">
      {title && (
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
          {title}
        </h2>
      )}
      <dl className="divide-y divide-line border-y border-line">{children}</dl>
    </section>
  );
}

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 py-2.5">
      <dt className="w-40 shrink-0 text-[13px] text-muted">{label}</dt>
      <dd className="min-w-0 flex-1 text-[14px] text-ink">{children}</dd>
    </div>
  );
}

/* ---------- editable fields ---------- */

function EditableHeading({
  value,
  onSave,
}: {
  value: string;
  onSave: (v: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false);
          onSave(draft.trim());
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setDraft(value);
            setEditing(false);
          }
        }}
        className="w-full border-b border-accent bg-transparent text-[22px] font-semibold tracking-tight text-ink outline-none"
      />
    );
  }
  return (
    <h1
      onClick={() => {
        setDraft(value);
        setEditing(true);
      }}
      className="cursor-text text-[22px] font-semibold tracking-tight text-ink"
    >
      {value}
    </h1>
  );
}

function TextRow({
  label,
  value,
  onSave,
  mono,
  busy,
}: {
  label: string;
  value: string | null;
  onSave: (v: string | null) => void;
  mono?: boolean;
  busy?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  return (
    <Row label={label}>
      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            setEditing(false);
            onSave(draft.trim() || null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") {
              setDraft(value ?? "");
              setEditing(false);
            }
          }}
          className={`w-full rounded border border-accent bg-app px-2 py-1 text-[14px] text-ink outline-none ${mono ? "font-mono" : ""}`}
        />
      ) : (
        <button
          onClick={() => {
            setDraft(value ?? "");
            setEditing(true);
          }}
          className={`-mx-2 w-full rounded px-2 py-1 text-left transition-colors hover:bg-hover ${mono ? "font-mono" : ""} ${value ? "text-ink" : "text-faint"}`}
        >
          {value || "Add"}
          {busy && <span className="ml-2 text-faint">…</span>}
        </button>
      )}
    </Row>
  );
}

function MoneyRow({
  label,
  value,
  onSave,
  busy,
}: {
  label: string;
  value: number | null;
  onSave: (v: number | null) => void;
  busy?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value?.toString() ?? "");
  return (
    <Row label={label}>
      {editing ? (
        <input
          autoFocus
          inputMode="decimal"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            setEditing(false);
            const n = parseFloat(draft.replace(/[$,\s]/g, ""));
            onSave(Number.isFinite(n) ? n : null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") {
              setDraft(value?.toString() ?? "");
              setEditing(false);
            }
          }}
          className="w-40 rounded border border-accent bg-app px-2 py-1 text-[14px] tabular-nums text-ink outline-none"
        />
      ) : (
        <button
          onClick={() => {
            setDraft(value?.toString() ?? "");
            setEditing(true);
          }}
          className={`-mx-2 rounded px-2 py-1 text-left tabular-nums transition-colors hover:bg-hover ${value != null ? "text-ink" : "text-faint"}`}
        >
          {value != null ? formatMoney(value) : "Add"}
          {busy && <span className="ml-2 text-faint">…</span>}
        </button>
      )}
    </Row>
  );
}

function SelectRow<T extends string>({
  label,
  value,
  options,
  onSave,
}: {
  label: string;
  value: T;
  options: readonly T[];
  onSave: (v: T) => void;
}) {
  return (
    <Row label={label}>
      <select
        value={value}
        onChange={(e) => onSave(e.target.value as T)}
        className="-ml-2 rounded border border-transparent bg-transparent px-2 py-1 text-[14px] text-ink transition-colors hover:border-line focus:border-accent"
      >
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </Row>
  );
}

function NotesRow({
  value,
  onSave,
}: {
  value: string | null;
  onSave: (v: string | null) => void;
}) {
  const [draft, setDraft] = useState(value ?? "");
  return (
    <div className="py-2.5">
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => onSave(draft.trim() || null)}
        rows={3}
        placeholder="Add notes…"
        className="w-full resize-y rounded-md border border-line bg-app px-3 py-2 text-[14px] leading-relaxed text-ink outline-none transition-colors focus:border-accent"
      />
    </div>
  );
}
