"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { US_STATES, type LeaseIntake } from "@/lib/types";
import {
  generateLeaseFromIntake,
  tokenizeUploadedLease,
  updateLeaseTemplate,
} from "@/actions/leases";
import { EMAIL_VARIABLES, SAMPLE_CONTEXT, renderTemplate } from "@/lib/email-vars";
import { RecordToast } from "@/components/record-view";
import { MedianBar, MedianDivider } from "@/components/median-bar";

const EMPTY_INTAKE: LeaseIntake = {
  state: null,
  furnishings: null,
  petsAllowed: null,
  petPolicy: null,
  smokingAllowed: null,
  quietHours: null,
  noiseRules: null,
  occupancyLimit: null,
  subletting: null,
  securityDeposit: null,
  lateFee: null,
  cancellation: null,
  additionalRules: null,
  legalStipulations: null,
};

const INPUT =
  "w-full rounded-[10px] border border-line-strong bg-app px-3 py-2 text-[13px] text-ink outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-faint focus:border-accent focus:shadow-[0_0_0_3px_rgba(255,106,61,0.10)]";

// Common furnishings for a furnished mid-term rental — the checkbox menu options.
const FURNISHINGS = [
  "Beds & linens",
  "Sofa & living-room seating",
  "Dining table & chairs",
  "Fully equipped kitchen",
  "Cookware & dishware",
  "Coffee maker",
  "Microwave",
  "Dishwasher",
  "Washer & dryer",
  "Smart TV",
  "High-speed Wi-Fi",
  "Desk / workspace",
  "Air conditioning",
  "Heating",
  "Towels & bath essentials",
  "Iron & ironing board",
  "Hair dryer",
  "Blackout curtains",
  "Cleaning supplies",
];

export function LeaseComposer({
  leaseBody,
  leaseIntake,
}: {
  leaseBody: string;
  leaseIntake: LeaseIntake | null;
}) {
  const [mode, setMode] = useState<"generate" | "upload">("generate");
  const [intake, setIntake] = useState<LeaseIntake>({
    ...EMPTY_INTAKE,
    ...(leaseIntake ?? {}),
  });
  const [draft, setDraft] = useState(leaseBody);
  const [saved, setSaved] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<null | "generate" | "convert" | "save">(null);

  // Upload panel state.
  const [pasted, setPasted] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const editorTextRef = useRef<HTMLTextAreaElement>(null);

  function set<K extends keyof LeaseIntake>(key: K, value: LeaseIntake[K]) {
    setIntake((s) => ({ ...s, [key]: value }));
  }

  function applyBody(body: string) {
    setDraft(body);
    setSaved(false);
    requestAnimationFrame(() =>
      editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  // Insert a {token} at the editor cursor (recognition over recall).
  function insertToken(token: string) {
    const tag = `{${token}}`;
    const ta = editorTextRef.current;
    if (!ta) {
      setDraft((d) => d + tag);
      setSaved(false);
      return;
    }
    const s = ta.selectionStart ?? draft.length;
    const e = ta.selectionEnd ?? draft.length;
    const next = draft.slice(0, s) + tag + draft.slice(e);
    setDraft(next);
    setSaved(false);
    requestAnimationFrame(() => {
      ta.focus();
      const pos = s + tag.length;
      ta.setSelectionRange(pos, pos);
    });
  }

  function generate() {
    setBusy("generate");
    start(async () => {
      const r = await generateLeaseFromIntake(intake);
      setBusy(null);
      if (r.ok && r.body) {
        applyBody(r.body);
        setToast("Lease drafted — review and save below.");
      } else {
        setToast(r.error ?? "Couldn't generate a lease.");
      }
    });
  }

  function convert() {
    setBusy("convert");
    start(async () => {
      const fd = new FormData();
      const file = fileRef.current?.files?.[0];
      if (file) fd.append("file", file);
      fd.append("pastedText", pasted);
      const r = await tokenizeUploadedLease(fd);
      setBusy(null);
      if (r.ok && r.body) {
        applyBody(r.body);
        setToast("Lease converted — review and save below.");
      } else {
        setToast(r.error ?? "Couldn't convert the lease.");
      }
    });
  }

  function save() {
    setBusy("save");
    start(async () => {
      try {
        await updateLeaseTemplate(draft);
        setSaved(true);
        setToast("Lease template saved.");
      } catch {
        setToast("Couldn't save the lease template.");
      } finally {
        setBusy(null);
      }
    });
  }

  return (
    <div className="max-w-2xl space-y-6">
      {/* Disclaimer — quiet but legible, tied to the brand with a median bar */}
      <div className="flex items-start gap-2.5 rounded-[10px] bg-surface-2 px-3.5 py-3 text-[12.5px] leading-relaxed">
        <MedianBar variant="marker" className="mt-0.5" />
        <p className="text-muted">
          <span className="font-semibold text-ink">A starting point, not legal advice.</span>{" "}
          AI drafts a lease from your answers — or your own uploaded one. Review it, edit
          anything, and check your state and local laws before you use it.
        </p>
      </div>

      {/* On-ramp switch — segmented rail on the chip surface */}
      <div
        role="tablist"
        aria-label="Lease source"
        className="flex gap-1 rounded-[10px] border border-line bg-surface-2 p-1"
      >
        {[
          { id: "generate" as const, label: "Generate with AI" },
          { id: "upload" as const, label: "Upload your own" },
        ].map((t) => {
          const on = mode === t.id;
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={on}
              onClick={() => setMode(t.id)}
              className="flex-1 rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors"
              style={{
                background: on ? "var(--color-surface)" : "transparent",
                color: on ? "var(--color-ink)" : "var(--color-muted)",
                boxShadow: on ? "var(--shadow-card)" : "none",
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {mode === "generate" ? (
        <div className="card space-y-7 p-5">
          <p className="text-[12.5px] leading-relaxed text-muted">
            Answer what applies — your company name and each reservation&apos;s details fill
            in automatically. Blank fields are skipped. You&apos;ll review and edit the draft
            before it&apos;s saved.
          </p>

          {/* ---- Property & furnishings ---- */}
          <Group label="Property & furnishings">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="State of operation">
                <select
                  value={intake.state ?? ""}
                  onChange={(e) => set("state", e.target.value || null)}
                  className={INPUT}
                >
                  <option value="">Select a state…</option>
                  {US_STATES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Occupancy / guest limit">
                <input
                  value={intake.occupancyLimit ?? ""}
                  onChange={(e) => set("occupancyLimit", e.target.value || null)}
                  className={INPUT}
                  placeholder="Max 4 guests; no overnight visitors 14+ days"
                />
              </Field>
            </div>
            <div>
              <span className="mb-1.5 block text-[12.5px] font-medium text-ink">
                Furnishings included
              </span>
              <FurnishingsSelect
                value={intake.furnishings}
                onChange={(v) => set("furnishings", v)}
              />
            </div>
          </Group>

          <MedianDivider />

          {/* ---- House rules ---- */}
          <Group label="House rules">
            <div className="grid gap-4 sm:grid-cols-3">
              <YesNo
                label="Pets?"
                value={intake.petsAllowed}
                onChange={(v) => set("petsAllowed", v)}
              />
              <YesNo
                label="Smoking?"
                value={intake.smokingAllowed}
                onChange={(v) => set("smokingAllowed", v)}
              />
              <YesNo
                label="Subletting?"
                value={intake.subletting}
                onChange={(v) => set("subletting", v)}
              />
            </div>
            {intake.petsAllowed && (
              <Field label="Pet policy">
                <input
                  value={intake.petPolicy ?? ""}
                  onChange={(e) => set("petPolicy", e.target.value || null)}
                  className={INPUT}
                  placeholder="Up to 2 dogs under 40lb; pet fee applies; no cats"
                />
              </Field>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Quiet hours">
                <input
                  value={intake.quietHours ?? ""}
                  onChange={(e) => set("quietHours", e.target.value || null)}
                  className={INPUT}
                  placeholder="10pm–8am"
                />
              </Field>
              <Field label="Noise / nuisance rules">
                <input
                  value={intake.noiseRules ?? ""}
                  onChange={(e) => set("noiseRules", e.target.value || null)}
                  className={INPUT}
                  placeholder="No parties or amplified music"
                />
              </Field>
            </div>
            <Field label="Additional house rules">
              <textarea
                value={intake.additionalRules ?? ""}
                onChange={(e) => set("additionalRules", e.target.value || null)}
                rows={2}
                className={`${INPUT} resize-y`}
                placeholder="Anything else guests must follow — parking, trash, keys…"
              />
            </Field>
          </Group>

          <MedianDivider />

          {/* ---- Deposit & terms ---- */}
          <Group label="Deposit & terms">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Security deposit">
                <input
                  value={intake.securityDeposit ?? ""}
                  onChange={(e) => set("securityDeposit", e.target.value || null)}
                  className={INPUT}
                  placeholder="One month's rent, refundable in 30 days"
                />
              </Field>
              <Field label="Late-payment fee">
                <input
                  value={intake.lateFee ?? ""}
                  onChange={(e) => set("lateFee", e.target.value || null)}
                  className={INPUT}
                  placeholder="$50 after a 3-day grace period"
                />
              </Field>
            </div>
            <Field label="Cancellation / early termination">
              <input
                value={intake.cancellation ?? ""}
                onChange={(e) => set("cancellation", e.target.value || null)}
                className={INPUT}
                placeholder="30 days' notice; deposit forfeited"
              />
            </Field>
            <Field label="Extra legal stipulations" optional>
              <textarea
                value={intake.legalStipulations ?? ""}
                onChange={(e) => set("legalStipulations", e.target.value || null)}
                rows={2}
                className={`${INPUT} resize-y`}
                placeholder="Specific clauses or notices you want included."
              />
            </Field>
          </Group>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line pt-4">
            <button
              onClick={generate}
              disabled={pending}
              className="btn btn-accent disabled:opacity-50"
            >
              {busy === "generate" ? "Drafting…" : "Generate lease template"}
            </button>
            <span className="text-[12px] text-faint">Fills the editor below — nothing saves yet.</span>
          </div>
        </div>
      ) : (
        <div className="card space-y-4 p-5">
          <p className="text-[12.5px] leading-relaxed text-muted">
            Upload your existing lease (PDF) or paste its text. AI keeps your exact wording
            and inserts the <Token>{"{variables}"}</Token> where the tenant, dates, rent, and
            address belong.
          </p>
          <Group label="Your lease">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                onClick={() => fileRef.current?.click()}
                className="btn btn-secondary"
              >
                Choose PDF
              </button>
              <span className="text-[12.5px] text-muted">
                {fileName ?? "No file chosen"}
              </span>
              <input
                ref={fileRef}
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(e) => setFileName(e.target.files?.[0]?.name ?? null)}
              />
            </div>
            <Field label="…or paste your lease text">
              <textarea
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                rows={7}
                className={`${INPUT} resize-y font-mono leading-relaxed`}
                placeholder="Paste the full text of your lease here…"
              />
            </Field>
          </Group>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line pt-4">
            <button
              onClick={convert}
              disabled={pending}
              className="btn btn-accent disabled:opacity-50"
            >
              {busy === "convert" ? "Converting…" : "Convert to template"}
            </button>
            <span className="text-[12px] text-faint">Fills the editor below — nothing saves yet.</span>
          </div>
        </div>
      )}

      <MedianDivider className="!my-2" />

      {/* Canonical template editor */}
      <div ref={editorRef} className="card space-y-4 p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MedianBar variant="marker" />
            <span className="eyebrow">Lease template</span>
          </div>
          {!saved && (
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-expense">
              Unsaved
            </span>
          )}
        </div>
        <p className="text-[12.5px] leading-relaxed text-muted">
          The agreement guests sign. Edit freely — <Token>{"{variables}"}</Token> fill from
          each reservation when you generate its lease.
        </p>
        <textarea
          ref={editorTextRef}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setSaved(false);
          }}
          rows={16}
          spellCheck={false}
          className="w-full resize-y rounded-[10px] border border-line-strong bg-app px-3.5 py-3 font-mono text-[12.5px] leading-relaxed text-ink outline-none transition-[border-color,box-shadow] duration-150 focus:border-accent focus:shadow-[0_0_0_3px_rgba(255,106,61,0.10)]"
        />

        {/* Variables — scannable, click-to-insert chips (no more comma wall) */}
        <div>
          <span className="eyebrow">Insert a variable</span>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {EMAIL_VARIABLES.map((v) => (
              <button
                key={v.token}
                type="button"
                title={`Insert {${v.token}} — ${v.label}`}
                onClick={() => insertToken(v.token)}
                className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] text-muted transition-colors hover:border-line-strong hover:bg-hover hover:text-ink"
                style={{ fontFamily: "var(--font-mono-label)" }}
              >
                {`{${v.token}}`}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3 border-t border-line pt-4">
          <button
            onClick={save}
            disabled={saved || pending}
            className="btn btn-primary disabled:opacity-50"
          >
            {busy === "save" ? "Saving…" : saved ? "Saved" : "Save template"}
          </button>
        </div>

        <PreviewInset text={renderTemplate(draft, SAMPLE_CONTEXT)} />
      </div>

      <RecordToast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

/* ---------- small building blocks ---------- */

// A labelled questionnaire group: median-bar eyebrow header + fields.
function Group({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2">
        <MedianBar variant="marker" />
        <span className="eyebrow">{label}</span>
      </div>
      {children}
    </section>
  );
}

function Field({
  label,
  optional,
  children,
}: {
  label: string;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12.5px] font-medium text-ink">
        {label}
        {optional && <span className="ml-1 font-normal text-faint">optional</span>}
      </span>
      {children}
    </label>
  );
}

// Inline {token} styling — matches the variable chips' mono treatment.
function Token({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="rounded bg-surface-2 px-1 py-px text-[0.92em] text-ink"
      style={{ fontFamily: "var(--font-mono-label)" }}
    >
      {children}
    </span>
  );
}

function YesNo({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean | null;
  onChange: (v: boolean) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <span className="mb-1.5 block text-[12.5px] font-medium text-ink">{label}</span>
      <div className="flex overflow-hidden rounded-[10px] border border-line-strong text-[13px]">
        {[
          { label: "Yes", v: true },
          { label: "No", v: false },
        ].map((opt, i) => {
          const on = value === opt.v;
          return (
            <button
              key={opt.label}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(opt.v)}
              className={`flex-1 px-3 py-2 font-medium transition-colors ${
                i === 0 ? "border-r border-line-strong" : ""
              }`}
              style={{
                // Ink-filled selection keeps median-orange reserved for the primary action.
                background: on ? "var(--color-ink)" : "var(--color-surface)",
                color: on ? "#fff" : "var(--color-muted)",
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Multi-select furnishings: a text-input-styled trigger that drops a checkbox menu.
// Stored as the comma-joined string the AI prompt + DB already expect; any tokens
// not in the option list (e.g. previously-typed extras) are preserved.
function FurnishingsSelect({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const tokens = (value ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const selected = new Set(tokens);
  const count = selected.size;

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function commit(next: Set<string>) {
    onChange(next.size ? Array.from(next).join(", ") : null);
  }
  function toggle(opt: string) {
    const next = new Set(selected);
    if (next.has(opt)) next.delete(opt);
    else next.add(opt);
    commit(next);
  }
  function selectAll() {
    commit(new Set([...selected, ...FURNISHINGS]));
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`${INPUT} flex items-center gap-2 text-left`}
      >
        <span className={`min-w-0 flex-1 truncate ${count ? "text-ink" : "text-faint"}`}>
          {count ? tokens.join(", ") : "Select furnishings…"}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {count > 0 && (
            <span className="rounded-full bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-muted">
              {count}
            </span>
          )}
          <Chevron open={open} />
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          aria-multiselectable
          className="absolute inset-x-0 top-[calc(100%+4px)] max-h-72 overflow-auto rounded-[10px] border border-line-strong bg-surface p-1.5 shadow-[var(--shadow-pop)]"
          style={{ zIndex: "var(--z-dropdown)" }}
        >
          <div className="flex items-center justify-between px-1.5 pb-1.5 pt-0.5">
            <span className="eyebrow">Furnishings</span>
            <div className="flex items-center gap-2 text-[11px] font-medium">
              <button type="button" onClick={selectAll} className="text-muted transition-colors hover:text-ink">
                All
              </button>
              <span className="text-line-strong">·</span>
              <button type="button" onClick={() => onChange(null)} className="text-muted transition-colors hover:text-ink">
                Clear
              </button>
            </div>
          </div>
          {FURNISHINGS.map((opt) => {
            const on = selected.has(opt);
            return (
              <label
                key={opt}
                className="flex cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1.5 text-[13px] text-ink transition-colors hover:bg-hover"
              >
                <Check on={on} />
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => toggle(opt)}
                  className="sr-only"
                />
                {opt}
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Ink-filled check to match the form's selection language (keeps orange reserved).
function Check({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors"
      style={{
        background: on ? "var(--color-ink)" : "var(--color-surface)",
        borderColor: on ? "var(--color-ink)" : "var(--color-line-strong)",
      }}
    >
      {on && (
        <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none" aria-hidden>
          <path
            d="M2.5 6.2 4.7 8.4 9.4 3.6"
            stroke="#fff"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </span>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 12 12"
      className={`h-3 w-3 text-muted transition-transform duration-150 ${open ? "rotate-180" : ""}`}
      fill="none"
      aria-hidden
    >
      <path
        d="M3 4.5 6 7.5 9 4.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// Sample-data preview, revealed inline. Inset paper surface — never a nested card.
function PreviewInset({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="text-[12px] text-muted transition-colors hover:text-ink"
      >
        {open ? "Hide preview" : "Preview with sample data"}
      </button>
      {open && (
        <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-[10px] border border-line bg-work p-4 font-sans text-[12.5px] leading-relaxed text-ink">
          {text}
        </pre>
      )}
    </div>
  );
}
