"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  ENTITIES,
  STRATEGIES,
  type Entity,
  type LeadAutonomy,
  type Settings,
  type Strategy,
} from "@/lib/types";
import { completeOnboarding, updateSettings } from "@/actions/settings";
import { disconnectGmailAction, startGmailConnect } from "@/actions/gmail";
import { previewFirstResponse } from "@/actions/leads";
import { createOnboardingProperty } from "@/actions/properties";
import { MedianBar } from "@/components/median-bar";
import { RecordToast } from "@/components/record-view";

const STEPS = [
  { id: "company", label: "Company basics" },
  { id: "gmail", label: "Connect Gmail" },
  { id: "ai", label: "AI agent" },
  { id: "property", label: "First property" },
] as const;

const INPUT =
  "w-full rounded-[10px] border border-line-strong bg-app px-3 py-2 text-[13px] text-ink outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-faint focus:border-accent focus:shadow-[0_0_0_3px_rgba(255,106,61,0.10)]";

export function OnboardingWizard({
  settings,
  gmail,
  initialStep,
  gmailFlag,
}: {
  settings: Settings;
  gmail: { connected: boolean; email: string | null; configured: boolean };
  initialStep: number;
  gmailFlag: "connected" | "error" | null;
}) {
  const router = useRouter();
  const [step, setStep] = useState(initialStep);
  const [pending, startTransition] = useTransition();
  const [toast, setToast] = useState<string | null>(
    gmailFlag === "connected"
      ? "Gmail connected."
      : gmailFlag === "error"
        ? "Couldn't connect Gmail — try again."
        : null,
  );

  // Step: company
  const [companyName, setCompanyName] = useState(settings.company_name);
  const [companySubtitle, setCompanySubtitle] = useState(
    settings.company_subtitle,
  );

  // Step: gmail
  const [gmailBusy, setGmailBusy] = useState(false);
  const [gmailConnected, setGmailConnected] = useState(gmail.connected);
  const [gmailEmail, setGmailEmail] = useState(gmail.email);

  // Step: AI agent
  const [voice, setVoice] = useState(settings.ai_voice_sample ?? "");
  const [signoff, setSignoff] = useState(settings.ai_signoff ?? "");
  const [autonomy, setAutonomy] = useState<LeadAutonomy>(settings.lead_autonomy);
  const [persona, setPersona] = useState(settings.kb_persona ?? "");
  const [policies, setPolicies] = useState(settings.kb_policies ?? "");
  const [preview, setPreview] = useState<{
    subject: string;
    body: string;
  } | null>(null);
  const [previewing, setPreviewing] = useState(false);

  // Step: first property
  const [propName, setPropName] = useState("");
  const [propAddress, setPropAddress] = useState("");
  const [propRent, setPropRent] = useState("");
  const [propBedrooms, setPropBedrooms] = useState("");
  const [propBathrooms, setPropBathrooms] = useState("");
  const [propEntity, setPropEntity] = useState<Entity>(ENTITIES[0]);
  const [propStrategy, setPropStrategy] = useState<Strategy>("MTR");

  // Lock background scroll while the modal is up — the dashboard behind it is
  // inert (blurred, not meant to be interacted with) until Finish or Skip.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const last = step === STEPS.length - 1;

  function goTo(next: number) {
    setStep(Math.max(0, Math.min(STEPS.length - 1, next)));
  }

  function saveCompanyAndNext() {
    startTransition(async () => {
      try {
        await updateSettings({
          company_name: companyName.trim() || "Modernova",
          company_subtitle: companySubtitle.trim() || "Property management",
        });
        goTo(step + 1);
      } catch {
        setToast("Couldn't save. Check your connection.");
      }
    });
  }

  async function connectGmail() {
    setGmailBusy(true);
    const res = await startGmailConnect("/?step=1");
    if (res.url) {
      window.location.href = res.url; // off to Google consent
    } else {
      setToast(res.error || "Couldn't start Gmail connect.");
      setGmailBusy(false);
    }
  }

  async function disconnectGmail() {
    setGmailBusy(true);
    try {
      await disconnectGmailAction();
      setGmailConnected(false);
      setGmailEmail(null);
    } catch {
      setToast("Couldn't disconnect Gmail.");
    } finally {
      setGmailBusy(false);
    }
  }

  async function runPreview() {
    setPreviewing(true);
    try {
      const r = await previewFirstResponse(voice || null, signoff || null);
      setPreview(r);
    } catch {
      setToast("Couldn't generate a preview.");
    } finally {
      setPreviewing(false);
    }
  }

  function saveAiAndNext() {
    startTransition(async () => {
      try {
        await updateSettings({
          ai_voice_sample: voice.trim() || null,
          ai_signoff: signoff.trim() || null,
          lead_autonomy: autonomy,
          kb_persona: persona.trim() || null,
          kb_policies: policies.trim() || null,
        });
        goTo(step + 1);
      } catch {
        setToast("Couldn't save. Check your connection.");
      }
    });
  }

  function finish() {
    startTransition(async () => {
      try {
        if (propName.trim()) {
          await createOnboardingProperty({
            name: propName.trim(),
            address: propAddress.trim() || null,
            monthly_rent: propRent ? Number(propRent) : null,
            bedrooms: propBedrooms ? Number(propBedrooms) : null,
            bathrooms: propBathrooms ? Number(propBathrooms) : null,
            entity: propEntity,
            strategy: propStrategy,
          });
        }
        await completeOnboarding();
        router.push("/");
      } catch {
        setToast(
          "Something went wrong finishing setup. You can pick this up later in Settings.",
        );
      }
    });
  }

  function skipAll() {
    startTransition(async () => {
      await completeOnboarding();
      router.push("/");
    });
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        background: "rgba(20,19,18,0.38)",
        backdropFilter: "blur(3px)",
      }}
      className="flex items-center justify-center overflow-y-auto p-4"
    >
      <div
        style={{
          background: "#FAFAF8",
          border: "1px solid #D8D4CB",
          borderRadius: 18,
          boxShadow: "0 30px 70px -20px rgba(20,19,18,0.45)",
          animation: "terraPalette .22s var(--ease-out-quint)",
        }}
        className="my-8 w-full max-w-2xl px-6 pb-8 pt-8"
      >
        <div className="mb-6 flex items-start justify-between">
          <div>
            <span className="eyebrow">
              Step {step + 1} of {STEPS.length} · Setup
            </span>
            <h1 className="mt-2 font-serif text-[28px] font-semibold">
              {STEPS[step].label}
            </h1>
          </div>
          <button
            onClick={skipAll}
            disabled={pending}
            className="mt-1 text-[12.5px] text-muted transition-colors hover:text-ink disabled:opacity-50"
          >
            Skip setup
          </button>
        </div>

        <ProgressBar step={step} />

      <div className="card mt-6 p-6">
        {step === 0 && (
          <div className="space-y-4">
            <Field label="Company name">
              <input
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className={INPUT}
                placeholder="Modernova"
              />
            </Field>
            <Field label="Subtitle" optional>
              <input
                value={companySubtitle}
                onChange={(e) => setCompanySubtitle(e.target.value)}
                className={INPUT}
                placeholder="Property management"
              />
            </Field>
          </div>
        )}

        {step === 1 && (
          <div className="text-[13px]">
            {gmailConnected ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted">
                  Connected as <span className="text-ink">{gmailEmail}</span> —
                  guests see mail from your Gmail, and replies sync to your
                  Inbox.
                </span>
                <button
                  onClick={disconnectGmail}
                  disabled={gmailBusy}
                  className="btn btn-secondary shrink-0"
                >
                  Disconnect
                </button>
              </div>
            ) : gmail.configured ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted">
                  Without this, the AI can score and draft replies but can&apos;t
                  send them. Takes one click.
                </span>
                <button
                  onClick={connectGmail}
                  disabled={gmailBusy}
                  className="btn btn-accent shrink-0"
                >
                  {gmailBusy ? "Connecting…" : "Connect Gmail"}
                </button>
              </div>
            ) : (
              <p className="text-muted">
                Connect-your-own-mailbox isn&apos;t configured yet for this
                account. You can set this up later in Settings → Email.
              </p>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <Field label="Autonomy">
              <select
                value={autonomy}
                onChange={(e) => setAutonomy(e.target.value as LeadAutonomy)}
                className={INPUT}
              >
                <option value="manual">Off — score only, I write</option>
                <option value="review">Review — AI drafts, I approve</option>
                <option value="auto">Autopilot — AI sends on its own</option>
              </select>
            </Field>
            <Field label="Your voice" optional>
              <textarea
                value={voice}
                onChange={(e) => setVoice(e.target.value)}
                rows={3}
                className={`${INPUT} resize-y`}
                placeholder="Paste a few sentences you've actually written to a guest."
              />
            </Field>
            <Field label="Sign-off" optional>
              <input
                value={signoff}
                onChange={(e) => setSignoff(e.target.value)}
                className={INPUT}
                placeholder="— Matt, Modernova"
              />
            </Field>
            <Field label="Persona" optional>
              <textarea
                value={persona}
                onChange={(e) => setPersona(e.target.value)}
                rows={2}
                className={`${INPUT} resize-y`}
                placeholder="Warm, fast, helpful. Mentions you're a hands-on owner who lives nearby."
              />
            </Field>
            <Field label="Policies" optional>
              <textarea
                value={policies}
                onChange={(e) => setPolicies(e.target.value)}
                rows={3}
                className={`${INPUT} resize-y`}
                placeholder="No smoking. Cats OK with $250 pet fee, no dogs. 30-night minimum."
              />
            </Field>

            <div className="card bg-app p-4">
              <div className="mb-2 flex items-center justify-between">
                <div className="text-[13px] font-medium text-ink">
                  Preview the first response
                </div>
                <button
                  onClick={runPreview}
                  disabled={previewing}
                  className="btn btn-primary disabled:opacity-50"
                >
                  {previewing ? "Generating…" : "Generate"}
                </button>
              </div>
              {preview ? (
                <div className="text-[13px]">
                  <div className="font-medium text-ink">{preview.subject}</div>
                  <p className="mt-1 whitespace-pre-wrap leading-relaxed text-muted">
                    {preview.body}
                  </p>
                </div>
              ) : (
                <p className="text-[12px] text-faint">
                  Runs against a sample travel-nurse inquiry so you can hear the
                  tone before it goes out.
                </p>
              )}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <Field label="Property name">
              <input
                value={propName}
                onChange={(e) => setPropName(e.target.value)}
                className={INPUT}
                placeholder="e.g. The Birchwood"
              />
            </Field>
            <Field label="Address" optional>
              <input
                value={propAddress}
                onChange={(e) => setPropAddress(e.target.value)}
                className={INPUT}
                placeholder="123 Main St, Nashville, TN"
              />
            </Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Monthly rent" optional>
                <input
                  inputMode="decimal"
                  value={propRent}
                  onChange={(e) => setPropRent(e.target.value)}
                  className={INPUT}
                  placeholder="2500"
                />
              </Field>
              <Field label="Bedrooms" optional>
                <input
                  inputMode="numeric"
                  value={propBedrooms}
                  onChange={(e) => setPropBedrooms(e.target.value)}
                  className={INPUT}
                  placeholder="2"
                />
              </Field>
              <Field label="Bathrooms" optional>
                <input
                  inputMode="numeric"
                  value={propBathrooms}
                  onChange={(e) => setPropBathrooms(e.target.value)}
                  className={INPUT}
                  placeholder="1"
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Entity">
                <select
                  value={propEntity}
                  onChange={(e) => setPropEntity(e.target.value as Entity)}
                  className={INPUT}
                >
                  {ENTITIES.map((e) => (
                    <option key={e} value={e}>
                      {e}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Strategy">
                <select
                  value={propStrategy}
                  onChange={(e) => setPropStrategy(e.target.value as Strategy)}
                  className={INPUT}
                >
                  {STRATEGIES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <p className="text-[12px] text-faint">
              Leave the name blank to skip this and add a property later from
              the Properties page.
            </p>
          </div>
        )}
      </div>

      <div className="mt-6 flex items-center justify-between">
        <button
          onClick={() => goTo(step - 1)}
          disabled={step === 0 || pending}
          className="btn btn-secondary disabled:opacity-40"
        >
          Back
        </button>
        {last ? (
          <button onClick={finish} disabled={pending} className="btn btn-accent">
            {pending ? "Finishing…" : "Finish"}
          </button>
        ) : step === 0 ? (
          <button
            onClick={saveCompanyAndNext}
            disabled={pending}
            className="btn btn-accent"
          >
            Next
          </button>
        ) : step === 2 ? (
          <button
            onClick={saveAiAndNext}
            disabled={pending}
            className="btn btn-accent"
          >
            Next
          </button>
        ) : (
          <button
            onClick={() => goTo(step + 1)}
            disabled={pending}
            className="btn btn-accent"
          >
            Next
          </button>
        )}
      </div>

        <RecordToast message={toast} onDismiss={() => setToast(null)} />
      </div>
    </div>
  );
}

function ProgressBar({ step }: { step: number }) {
  return (
    <div className="flex items-center">
      {STEPS.map((s, i) => (
        <div key={s.id} className="flex flex-1 items-center last:flex-none">
          <MedianBar variant="marker" active={i <= step} />
          {i < STEPS.length - 1 && (
            <div
              className="mx-1.5 h-px flex-1"
              style={{
                background:
                  i < step ? "var(--color-accent)" : "var(--color-line)",
              }}
            />
          )}
        </div>
      ))}
    </div>
  );
}

function Field({
  label,
  optional,
  children,
}: {
  label: string;
  optional?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12.5px] font-medium text-ink">
        {label}
        {optional && (
          <span className="ml-1 font-normal text-faint">optional</span>
        )}
      </span>
      {children}
    </label>
  );
}
