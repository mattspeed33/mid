"use client";

import { useRef, useState, useTransition } from "react";
import { US_STATES, type LeaseIntake } from "@/lib/types";
import {
  generateLeaseFromIntake,
  tokenizeUploadedLease,
  updateLeaseTemplate,
} from "@/actions/leases";
import { EMAIL_VARIABLES, SAMPLE_CONTEXT, renderTemplate } from "@/lib/email-vars";
import { RecordToast } from "@/components/record-view";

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
  "w-full rounded-md border border-line bg-app px-3 py-2 text-[13px] text-ink outline-none transition-colors focus:border-accent";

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
    <div className="space-y-4">
      {/* Disclaimer */}
      <div className="rounded-md border border-line bg-app px-3 py-2.5 text-[12px] leading-relaxed text-muted">
        <span className="font-semibold text-ink">A starting point, not legal advice.</span>{" "}
        AI drafts a lease from your answers (or your uploaded lease). Review it, edit
        anything, and check your state and local laws before using it.
      </div>

      {/* On-ramp switch */}
      <div className="flex gap-1 rounded-md border border-line bg-app p-1 text-[13px]">
        {[
          { id: "generate" as const, label: "Generate with AI" },
          { id: "upload" as const, label: "Upload your own" },
        ].map((t) => {
          const on = mode === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setMode(t.id)}
              className="flex-1 rounded px-3 py-1.5 font-medium transition-colors"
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
        <div className="card space-y-3 p-4">
          <p className="text-[12px] text-muted">
            Answer what applies — your company name and each reservation&apos;s details fill
            in automatically. Blank fields are skipped.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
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
                placeholder="e.g. Max 4 occupants; no overnight guests over 14 days"
              />
            </Field>
          </div>

          <Field label="Furnishings included">
            <textarea
              value={intake.furnishings ?? ""}
              onChange={(e) => set("furnishings", e.target.value || null)}
              rows={2}
              className={`${INPUT} resize-y`}
              placeholder="Fully furnished — beds & linens, sofa, dining set, fully equipped kitchen, washer/dryer, smart TV…"
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <YesNo
              label="Pets allowed?"
              value={intake.petsAllowed}
              onChange={(v) => set("petsAllowed", v)}
            />
            <YesNo
              label="Smoking allowed?"
              value={intake.smokingAllowed}
              onChange={(v) => set("smokingAllowed", v)}
            />
          </div>

          {intake.petsAllowed && (
            <Field label="Pet policy">
              <input
                value={intake.petPolicy ?? ""}
                onChange={(e) => set("petPolicy", e.target.value || null)}
                className={INPUT}
                placeholder="e.g. Up to 2 dogs under 40lb; pet fee applies; no cats"
              />
            </Field>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Quiet hours">
              <input
                value={intake.quietHours ?? ""}
                onChange={(e) => set("quietHours", e.target.value || null)}
                className={INPUT}
                placeholder="e.g. 10pm–8am"
              />
            </Field>
            <Field label="Noise / nuisance rules">
              <input
                value={intake.noiseRules ?? ""}
                onChange={(e) => set("noiseRules", e.target.value || null)}
                className={INPUT}
                placeholder="e.g. No parties or amplified music"
              />
            </Field>
            <Field label="Security deposit">
              <input
                value={intake.securityDeposit ?? ""}
                onChange={(e) => set("securityDeposit", e.target.value || null)}
                className={INPUT}
                placeholder="e.g. One month's rent, refundable within 30 days"
              />
            </Field>
            <Field label="Late-payment fee">
              <input
                value={intake.lateFee ?? ""}
                onChange={(e) => set("lateFee", e.target.value || null)}
                className={INPUT}
                placeholder="e.g. $50 after a 3-day grace period"
              />
            </Field>
            <Field label="Cancellation / early termination">
              <input
                value={intake.cancellation ?? ""}
                onChange={(e) => set("cancellation", e.target.value || null)}
                className={INPUT}
                placeholder="e.g. 30 days' notice; deposit forfeited"
              />
            </Field>
            <YesNo
              label="Subletting allowed?"
              value={intake.subletting}
              onChange={(v) => set("subletting", v)}
            />
          </div>

          <Field label="Additional house rules">
            <textarea
              value={intake.additionalRules ?? ""}
              onChange={(e) => set("additionalRules", e.target.value || null)}
              rows={2}
              className={`${INPUT} resize-y`}
              placeholder="Anything else guests must follow — parking, trash, keys, etc."
            />
          </Field>
          <Field label="Extra legal stipulations (optional)">
            <textarea
              value={intake.legalStipulations ?? ""}
              onChange={(e) => set("legalStipulations", e.target.value || null)}
              rows={2}
              className={`${INPUT} resize-y`}
              placeholder="Specific clauses or notices you want included."
            />
          </Field>

          <button
            onClick={generate}
            disabled={pending}
            className="btn btn-accent disabled:opacity-50"
          >
            {busy === "generate" ? "Drafting…" : "Generate lease template"}
          </button>
        </div>
      ) : (
        <div className="card space-y-3 p-4">
          <p className="text-[12px] text-muted">
            Upload your existing lease (PDF) or paste its text. AI keeps your wording and
            inserts the <code className="text-ink">{"{variables}"}</code> where the tenant,
            dates, rent, and address belong.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => fileRef.current?.click()}
              className="btn btn-secondary"
            >
              Choose PDF
            </button>
            <span className="text-[12px] text-muted">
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
              rows={6}
              className={`${INPUT} resize-y font-mono`}
              placeholder="Paste the full text of your lease here…"
            />
          </Field>
          <button
            onClick={convert}
            disabled={pending}
            className="btn btn-accent disabled:opacity-50"
          >
            {busy === "convert" ? "Converting…" : "Convert to template"}
          </button>
        </div>
      )}

      {/* Canonical template editor */}
      <div ref={editorRef} className="card space-y-2 p-4">
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-semibold text-ink">Lease template</span>
          {!saved && <span className="text-[12px] text-faint">Unsaved changes</span>}
        </div>
        <p className="text-[12px] text-muted">
          The agreement guests sign. Edit freely — <code className="text-ink">{"{variables}"}</code>{" "}
          fill from each reservation when you generate its lease.
        </p>
        <textarea
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setSaved(false);
          }}
          rows={16}
          className="w-full resize-y rounded-md border border-line bg-app px-3 py-2 font-mono text-[12px] leading-relaxed text-ink outline-none transition-colors focus:border-accent"
        />
        <div className="flex items-center gap-2">
          <button
            onClick={save}
            disabled={saved || pending}
            className="btn btn-primary disabled:opacity-50"
          >
            {busy === "save" ? "Saving…" : "Save template"}
          </button>
        </div>
        <p className="text-[12px] text-muted">
          Variables: {EMAIL_VARIABLES.map((v) => `{${v.token}}`).join(", ")}
        </p>
        <details className="[&_summary]:cursor-pointer">
          <summary className="text-[12px] text-muted hover:text-ink">
            Preview with sample data
          </summary>
          <pre className="card mt-2 max-h-80 overflow-auto whitespace-pre-wrap p-4 font-sans text-[12px] leading-relaxed text-ink">
            {renderTemplate(draft, SAMPLE_CONTEXT)}
          </pre>
        </details>
      </div>

      <RecordToast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12px] font-medium text-muted">{label}</span>
      {children}
    </label>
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
    <div>
      <span className="mb-1 block text-[12px] font-medium text-muted">{label}</span>
      <div className="flex overflow-hidden rounded-md border border-line-strong text-[13px]">
        {[
          { label: "Yes", v: true },
          { label: "No", v: false },
        ].map((opt) => {
          const on = value === opt.v;
          return (
            <button
              key={opt.label}
              type="button"
              onClick={() => onChange(opt.v)}
              className="flex-1 px-3 py-1.5 font-medium transition-colors"
              style={{
                background: on ? "var(--color-accent)" : "var(--color-surface)",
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
