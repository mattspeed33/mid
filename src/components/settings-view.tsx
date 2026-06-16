"use client";

import { useState } from "react";
import {
  CATEGORIES,
  ENTITIES,
  DEFAULT_SETTINGS,
  type Category,
  type Entity,
  type EntityPref,
  type KbFaq,
  type LeadAutonomy,
  type Settings,
} from "@/lib/types";
import { formatMoney } from "@/lib/format";
import {
  updateEntityPref,
  updateEntityStripe,
  updateSettings,
} from "@/actions/settings";
import { sendTest } from "@/actions/email";
import { disconnectGmailAction, startGmailConnect } from "@/actions/gmail";
import { updateLeaseTemplate } from "@/actions/leases";
import { previewFirstResponse } from "@/actions/leads";
import {
  disconnectFf,
  finishFfConnect,
  startFfConnect,
  type FfStatus,
} from "@/actions/ff-connect";
import {
  EMAIL_VARIABLES,
  SAMPLE_CONTEXT,
  renderTemplate,
} from "@/lib/email-vars";
import {
  FieldRow,
  MoneyField,
  NumberField,
  RecordToast,
  Tabs,
  TextField,
} from "@/components/record-view";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const SWATCHES = [
  "oklch(0.55 0.13 285)",
  "oklch(0.56 0.11 215)",
  "oklch(0.6 0.12 200)",
  "oklch(0.58 0.13 158)",
  "oklch(0.64 0.13 70)",
  "oklch(0.64 0.16 40)",
  "oklch(0.58 0.18 25)",
  "oklch(0.6 0.15 340)",
];

const SELECT =
  "h-8 rounded-sm border border-line-strong bg-surface px-2.5 text-[13px] text-ink shadow-card outline-none transition-colors hover:border-faint focus:border-accent";

export function SettingsView({
  settings,
  entityPrefs,
  emailKeyConfigured,
  platformSender,
  gmail,
  leaseBody,
  entityStripeStatus,
  leadIngestAddress,
  ffStatus,
}: {
  settings: Settings;
  entityPrefs: EntityPref[];
  emailKeyConfigured: boolean;
  platformSender: string | null;
  gmail: { connected: boolean; email: string | null; configured: boolean };
  leaseBody: string;
  entityStripeStatus: Record<string, { secret: boolean; webhook: boolean }>;
  leadIngestAddress: string | null;
  ffStatus: FfStatus;
}) {
  const [s, setS] = useState(settings);
  const [gmailBusy, setGmailBusy] = useState(false);
  const [leaseDraft, setLeaseDraft] = useState(leaseBody);
  const [leaseSaved, setLeaseSaved] = useState(true);
  const [voice, setVoice] = useState(settings.ai_voice_sample ?? "");
  const [signoff, setSignoff] = useState(settings.ai_signoff ?? "");
  const [preview, setPreview] = useState<{ subject: string; body: string } | null>(
    null,
  );
  const [previewing, setPreviewing] = useState(false);
  const [ffLiveUrl, setFfLiveUrl] = useState<string | null>(null);
  const [ffBusy, setFfBusy] = useState(false);
  const [persona, setPersona] = useState(settings.kb_persona ?? "");
  const [policies, setPolicies] = useState(settings.kb_policies ?? "");
  const [faqs, setFaqs] = useState<KbFaq[]>(settings.kb_faqs ?? []);
  const [faqsSaved, setFaqsSaved] = useState(true);
  const [prefs, setPrefs] = useState<Record<Entity, EntityPref | undefined>>(
    () => {
      const m = {} as Record<Entity, EntityPref | undefined>;
      for (const p of entityPrefs) m[p.entity] = p;
      return m;
    },
  );
  const [toast, setToast] = useState<string | null>(null);
  const [testTo, setTestTo] = useState("");
  const [testing, setTesting] = useState(false);

  async function runTest() {
    const to = testTo.trim();
    if (!to) return;
    setTesting(true);
    try {
      const res = await sendTest(to);
      setToast(res.ok ? `Test sent to ${to}.` : res.error || "Test failed.");
    } catch (e) {
      setToast("Test failed.");
      console.error(e);
    } finally {
      setTesting(false);
    }
  }

  async function connectFf() {
    setFfBusy(true);
    try {
      const r = await startFfConnect();
      if (r.ok && r.liveViewUrl) setFfLiveUrl(r.liveViewUrl);
      else setToast(r.error || "Couldn't start the connection.");
    } finally {
      setFfBusy(false);
    }
  }

  async function finishFf() {
    setFfBusy(true);
    try {
      const r = await finishFfConnect();
      setFfLiveUrl(null);
      if (r.ok) window.location.reload();
      else setToast(r.error || "Couldn't finish connecting.");
    } finally {
      setFfBusy(false);
    }
  }

  async function disconnectFfAction() {
    setFfBusy(true);
    try {
      await disconnectFf();
      window.location.reload();
    } catch {
      setToast("Couldn't disconnect.");
      setFfBusy(false);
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

  async function save<K extends keyof Settings>(key: K, value: Settings[K]) {
    if (s[key] === value) return;
    const prev = s;
    setS({ ...s, [key]: value });
    try {
      await updateSettings({ [key]: value } as Partial<Settings>);
    } catch (e) {
      setS(prev);
      setToast("Couldn't save setting. Check your connection.");
      console.error(e);
    }
  }

  async function connectGmail() {
    setGmailBusy(true);
    const res = await startGmailConnect();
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
      window.location.reload();
    } catch {
      setToast("Couldn't disconnect Gmail.");
      setGmailBusy(false);
    }
  }

  async function saveEntity(
    entity: Entity,
    patch: Partial<Pick<EntityPref, "display_name" | "color">>,
  ) {
    const prev = prefs;
    setPrefs({
      ...prefs,
      [entity]: {
        entity,
        display_name: prefs[entity]?.display_name ?? null,
        color: prefs[entity]?.color ?? null,
        updated_at: "",
        ...patch,
      },
    });
    try {
      await updateEntityPref(entity, patch);
    } catch (e) {
      setPrefs(prev);
      setToast("Couldn't save entity. Check your connection.");
      console.error(e);
    }
  }

  return (
    <div className="terra-fade mx-auto max-w-3xl px-10 pb-20 pt-9">
      <div className="eyebrow flex items-center justify-between">
        <span>Nº 09 · Settings</span>
        <span>Business defaults</span>
      </div>
      <h1 className="mb-1 mt-3.5 font-serif text-[32px] font-semibold">Settings</h1>
      <p className="mb-5 text-[15px] text-muted">
        Business defaults that the rest of the app reads from.
      </p>

      <Tabs
        idBase="settings"
        tabs={[
          {
            id: "general",
            label: "General",
            content: (
              <Card>
                <FieldRow icon="building" label="Company">
                  <TextField
                    value={s.company_name}
                    onSave={(v) => save("company_name", v || "Modernova")}
                  />
                </FieldRow>
                <FieldRow icon="note" label="Subtitle">
                  <TextField
                    value={s.company_subtitle}
                    onSave={(v) =>
                      save("company_subtitle", v || "Property management")
                    }
                  />
                </FieldRow>
              </Card>
            ),
          },
          {
            id: "ai",
            label: "AI & Pipeline",
            content: (
              <>
                {/* Furnished Finder connection — the always-on agent runs off this. */}
                <div className="card mb-3 p-4 text-[13px]">
                  <div className="font-medium text-ink">Furnished Finder</div>
                  {!ffStatus.configured ? (
                    <p className="mt-1 text-[12px] text-muted">
                      Connecting Furnished Finder isn&apos;t available yet (the
                      browser service isn&apos;t configured).
                    </p>
                  ) : ffStatus.status === "connected" ? (
                    <div className="mt-1 flex items-center justify-between gap-3">
                      <span className="text-muted">
                        <span className="text-income">● Connected</span>
                        {ffStatus.label ? ` as ${ffStatus.label}` : ""} — the
                        agent imports your inbox and replies automatically.
                        {ffStatus.lastSyncedAt
                          ? ` Last sync ${new Date(ffStatus.lastSyncedAt).toLocaleString()}.`
                          : ""}
                      </span>
                      <button
                        onClick={disconnectFfAction}
                        disabled={ffBusy}
                        className="shrink-0 rounded-md border border-line px-2.5 py-1 text-[12px] text-muted transition-colors hover:text-ink disabled:opacity-50"
                      >
                        Disconnect
                      </button>
                    </div>
                  ) : (
                    <div className="mt-1 flex items-center justify-between gap-3">
                      <span className="text-muted">
                        {ffStatus.status === "expired"
                          ? "⚠ Your Furnished Finder session expired — reconnect to resume."
                          : "Log in once and the agent runs for you 24/7 — no laptop needed."}
                      </span>
                      <button
                        onClick={connectFf}
                        disabled={ffBusy}
                        className="shrink-0 rounded-md bg-accent px-2.5 py-1 text-[12px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        {ffBusy
                          ? "Opening…"
                          : ffStatus.status === "expired"
                            ? "Reconnect"
                            : "Connect Furnished Finder"}
                      </button>
                    </div>
                  )}
                </div>

                <p className="mb-3 text-[12px] text-muted">
                  How the AI handles new leads: enrich, score, and draft your
                  first response. Pick how much it does on its own.
                </p>
                <Card>
                  <FieldRow icon="status" label="Autonomy">
                    <select
                      value={s.lead_autonomy}
                      onChange={(e) =>
                        save("lead_autonomy", e.target.value as LeadAutonomy)
                      }
                      className={SELECT}
                    >
                      <option value="manual">Manual — score only, I draft</option>
                      <option value="review">Review — AI drafts, I approve</option>
                      <option value="auto">Auto — AI sends on its own</option>
                    </select>
                  </FieldRow>
                  <FieldRow icon="mail" label="Email me about new leads">
                    <Toggle
                      checked={s.notify_new_leads}
                      onChange={(v) => save("notify_new_leads", v)}
                    />
                  </FieldRow>
                </Card>
                <p className="mt-2 text-[12px] text-muted">
                  Get an email the moment a new inquiry lands. Turn this off to run
                  fully hands-off in Auto mode.
                </p>

                <Card className="mt-3">
                  <div className="mb-2 text-[13px] font-medium text-ink">
                    Your voice
                  </div>
                  <p className="mb-2 text-[12px] text-muted">
                    Paste a few sentences you&apos;ve actually written to a guest.
                    The AI mirrors this tone.
                  </p>
                  <textarea
                    value={voice}
                    onChange={(e) => setVoice(e.target.value)}
                    onBlur={() => save("ai_voice_sample", voice || null)}
                    rows={4}
                    placeholder="e.g. Hey! So glad you reached out — the place is cozy and super close to the hospital…"
                    className="w-full resize-y rounded-md border border-line bg-app px-3 py-2 text-[13px] leading-relaxed text-ink outline-none transition-colors focus:border-accent"
                  />
                  <div className="mt-3 text-[13px] font-medium text-ink">
                    Sign-off
                  </div>
                  <input
                    value={signoff}
                    onChange={(e) => setSignoff(e.target.value)}
                    onBlur={() => save("ai_signoff", signoff || null)}
                    placeholder="— Matt, Modernova"
                    className={`${SELECT} mt-1 w-full`}
                  />
                </Card>

                <div className="card mt-3 p-4">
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
                      <div className="font-medium text-ink">
                        {preview.subject}
                      </div>
                      <p className="mt-1 whitespace-pre-wrap leading-relaxed text-muted">
                        {preview.body}
                      </p>
                    </div>
                  ) : (
                    <p className="text-[12px] text-faint">
                      Runs against a sample travel-nurse inquiry so you can hear
                      the tone before it goes out.
                    </p>
                  )}
                </div>

                <Card className="mt-3">
                  <div className="mb-1 text-[13px] font-medium text-ink">
                    Capture Furnished Finder leads by email
                  </div>
                  {leadIngestAddress ? (
                    <p className="text-[12px] leading-relaxed text-muted">
                      Auto-forward your FF notification emails to this address and
                      they&apos;ll land in your pipeline automatically:
                      <br />
                      <code className="mt-1 inline-block rounded bg-surface-2 px-2 py-1 text-[12px] text-ink">
                        {leadIngestAddress}
                      </code>
                    </p>
                  ) : (
                    <p className="text-[12px] text-muted">
                      Email capture needs a platform inbound domain
                      (PLATFORM_INBOUND_DOMAIN) configured.
                    </p>
                  )}
                </Card>
              </>
            ),
          },
          {
            id: "kb",
            label: "Knowledge base",
            content: (
              <>
                <p className="mb-3 text-[12px] text-muted">
                  What the AI answers and negotiates from when it talks to leads on
                  Furnished Finder. The more you give it, the less it has to escalate
                  to you.
                </p>
                <Card>
                  <FieldRow icon="money" label="Max discount">
                    <NumberField
                      value={s.max_discount_pct}
                      suffix="% off list"
                      onSave={(v) => save("max_discount_pct", v)}
                    />
                  </FieldRow>
                  <FieldRow icon="hash" label="Min stay">
                    <NumberField
                      value={s.min_stay_nights}
                      suffix="nights"
                      onSave={(v) => save("min_stay_nights", v)}
                    />
                  </FieldRow>
                  <FieldRow icon="calendar" label="Max vacancy">
                    <NumberField
                      value={s.max_vacancy_days}
                      suffix="days between bookings"
                      onSave={(v) => save("max_vacancy_days", v)}
                    />
                  </FieldRow>
                  <FieldRow icon="phone" label="Direct phone">
                    <TextField
                      value={s.direct_phone}
                      onSave={(v) => save("direct_phone", v)}
                    />
                  </FieldRow>
                  <FieldRow icon="mail" label="Direct email">
                    <TextField
                      value={s.direct_email}
                      onSave={(v) => save("direct_email", v)}
                    />
                  </FieldRow>
                </Card>
                <p className="mt-2 text-[12px] text-muted">
                  The AI may discount down to {s.max_discount_pct ? `${s.max_discount_pct}% off` : "your floor"};
                  below that it pauses and pulls you in. Set a hard floor per
                  property on each property&apos;s page. <strong className="font-medium text-ink">Max vacancy</strong>{" "}
                  caps the idle gap it&apos;ll leave next to an existing booking —
                  dates that strand a bigger gap aren&apos;t offered freely.
                </p>

                <Card className="mt-3">
                  <div className="mb-1 text-[13px] font-medium text-ink">
                    Persona / voice
                  </div>
                  <p className="mb-2 text-[12px] text-muted">
                    How the bot should sound (it speaks as you).
                  </p>
                  <textarea
                    value={persona}
                    onChange={(e) => setPersona(e.target.value)}
                    onBlur={() => save("kb_persona", persona || null)}
                    rows={3}
                    placeholder="Warm, fast, helpful. Mentions you're a hands-on owner who lives nearby."
                    className="w-full resize-y rounded-md border border-line bg-app px-3 py-2 text-[13px] leading-relaxed text-ink outline-none focus:border-accent"
                  />
                  <div className="mt-3 text-[13px] font-medium text-ink">
                    Policies
                  </div>
                  <p className="mb-2 text-[12px] text-muted">
                    Pets, smoking, parking, guests, application requirements — free text.
                  </p>
                  <textarea
                    value={policies}
                    onChange={(e) => setPolicies(e.target.value)}
                    onBlur={() => save("kb_policies", policies || null)}
                    rows={4}
                    placeholder="No smoking. Cats OK with $250 pet fee, no dogs. 1 reserved parking spot. 30-night minimum."
                    className="w-full resize-y rounded-md border border-line bg-app px-3 py-2 text-[13px] leading-relaxed text-ink outline-none focus:border-accent"
                  />
                </Card>

                <Card className="mt-3">
                  <div className="mb-2 flex items-center justify-between">
                    <div className="text-[13px] font-medium text-ink">FAQs</div>
                    <button
                      onClick={() => {
                        setFaqs([...faqs, { q: "", a: "" }]);
                        setFaqsSaved(false);
                      }}
                      className="btn btn-secondary"
                    >
                      Add FAQ
                    </button>
                  </div>
                  {faqs.length === 0 ? (
                    <p className="text-[12px] text-faint">
                      No FAQs yet. Add the questions travelers always ask.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {faqs.map((f, i) => (
                        <div key={i} className="rounded-md border border-line p-2">
                          <input
                            value={f.q}
                            onChange={(e) => {
                              const next = [...faqs];
                              next[i] = { ...next[i], q: e.target.value };
                              setFaqs(next);
                              setFaqsSaved(false);
                            }}
                            placeholder="Question"
                            className="w-full rounded-md border border-line bg-app px-2.5 py-1.5 text-[13px] font-medium text-ink outline-none focus:border-accent"
                          />
                          <textarea
                            value={f.a}
                            onChange={(e) => {
                              const next = [...faqs];
                              next[i] = { ...next[i], a: e.target.value };
                              setFaqs(next);
                              setFaqsSaved(false);
                            }}
                            rows={2}
                            placeholder="Answer"
                            className="mt-1 w-full resize-y rounded-md border border-line bg-app px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
                          />
                          <button
                            onClick={() => {
                              setFaqs(faqs.filter((_, j) => j !== i));
                              setFaqsSaved(false);
                            }}
                            className="mt-1 text-[12px] text-muted hover:text-expense"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      onClick={async () => {
                        try {
                          await updateSettings({
                            kb_faqs: faqs.filter((f) => f.q.trim() || f.a.trim()),
                          });
                          setFaqsSaved(true);
                          setToast("FAQs saved.");
                        } catch {
                          setToast("Couldn't save FAQs.");
                        }
                      }}
                      disabled={faqsSaved}
                      className="btn btn-primary disabled:opacity-50"
                    >
                      Save FAQs
                    </button>
                    {!faqsSaved && (
                      <span className="text-[12px] text-faint">Unsaved changes</span>
                    )}
                  </div>
                </Card>
              </>
            ),
          },
          {
            id: "email",
            label: "Email",
            content: (
              <>
                <div className="mb-3 flex items-center gap-2 text-[12px]">
                  <span
                    className={
                      emailKeyConfigured ? "text-income" : "text-muted"
                    }
                  >
                    {emailKeyConfigured
                      ? "● API key configured"
                      : "○ No API key — set RESEND_API_KEY in the environment"}
                  </span>
                </div>
                {/* Tier 1: connect your own Gmail to send from your real address. */}
                <div className="card mb-3 p-4 text-[13px]">
                  <div className="font-medium text-ink">Your email address</div>
                  {gmail.connected ? (
                    <div className="mt-1 flex items-center justify-between gap-3">
                      <span className="text-muted">
                        Connected as{" "}
                        <span className="text-ink">{gmail.email}</span> — guests
                        see mail from your Gmail, and replies sync to your Inbox.
                      </span>
                      <button
                        onClick={disconnectGmail}
                        disabled={gmailBusy}
                        className="shrink-0 rounded-md border border-line px-2.5 py-1 text-[12px] text-muted transition-colors hover:text-ink disabled:opacity-50"
                      >
                        Disconnect
                      </button>
                    </div>
                  ) : gmail.configured ? (
                    <div className="mt-1 flex items-center justify-between gap-3">
                      <span className="text-muted">
                        Send from your own address (one click, no DNS).
                        Otherwise the platform sender below is used.
                      </span>
                      <button
                        onClick={connectGmail}
                        disabled={gmailBusy}
                        className="shrink-0 rounded-md bg-accent px-2.5 py-1 text-[12px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        {gmailBusy ? "Connecting…" : "Connect Gmail"}
                      </button>
                    </div>
                  ) : (
                    <p className="mt-1 text-[12px] text-muted">
                      Connect-your-own-mailbox isn&apos;t configured yet (needs
                      the Google OAuth client).
                    </p>
                  )}
                </div>
                {/* Tier 0: with the platform sender configured and no custom
                    From email set, sending + reply capture work with no setup. */}
                {!gmail.connected && platformSender && !s.from_email ? (
                  <div className="card border-income/30 bg-income/5 p-4 text-[13px]">
                    <div className="font-medium text-ink">
                      ✓ Sending is active — no setup needed
                    </div>
                    <p className="mt-1 text-[12px] text-muted">
                      Emails to guests go out as{" "}
                      <span className="text-ink">
                        {s.from_name || s.company_name} &lt;{platformSender}&gt;
                      </span>{" "}
                      and replies land back in your Inbox automatically. Set a
                      display name below.
                    </p>
                  </div>
                ) : null}
                <Card>
                  <FieldRow icon="building" label="From name">
                    <TextField
                      value={s.from_name}
                      onSave={(v) => save("from_name", v)}
                    />
                  </FieldRow>
                </Card>
                <details className="mt-3 [&_summary]:cursor-pointer">
                  <summary className="text-[12px] text-muted hover:text-ink">
                    Advanced — send from your own domain (optional)
                  </summary>
                  <Card className="mt-2">
                    <FieldRow icon="mail" label="From email">
                      <TextField
                        value={s.from_email}
                        onSave={(v) => save("from_email", v)}
                      />
                    </FieldRow>
                    <FieldRow icon="mail" label="Reply-to">
                      <TextField
                        value={s.reply_to}
                        onSave={(v) => save("reply_to", v)}
                      />
                    </FieldRow>
                    <FieldRow icon="globe" label="Inbound domain">
                      <TextField
                        value={s.inbound_domain}
                        onSave={(v) => save("inbound_domain", v)}
                      />
                    </FieldRow>
                  </Card>
                  <p className="mt-2 text-[12px] text-muted">
                    Leave blank to use the platform sender above. To use your own
                    address, the From email must be on a domain you&apos;ve
                    verified in Resend, and Inbound domain powers reply capture.
                  </p>
                </details>
                <div className="card mt-3 p-4">
                  <div className="mb-2 text-[13px] font-medium text-ink">
                    Send a test
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="email"
                      value={testTo}
                      onChange={(e) => setTestTo(e.target.value)}
                      placeholder="you@email.com"
                      className={`${SELECT} flex-1`}
                    />
                    <button
                      onClick={runTest}
                      disabled={testing || !testTo.trim()}
                      className="btn btn-primary"
                    >
                      {testing ? "Sending…" : "Send test"}
                    </button>
                  </div>
                </div>
              </>
            ),
          },
          {
            id: "pricing",
            label: "Pricing",
            content: (
              <>
                <Card>
                  <FieldRow icon="hash" label="Rent basis">
                    <NumberField
                      value={s.rent_days_basis}
                      suffix="days / month"
                      onSave={(v) =>
                        save("rent_days_basis", v ?? DEFAULT_SETTINGS.rent_days_basis)
                      }
                    />
                  </FieldRow>
                  <FieldRow icon="money" label="Cleaning fee">
                    <MoneyField
                      value={s.default_cleaning_fee}
                      format={formatMoney}
                      onSave={(v) => save("default_cleaning_fee", v)}
                    />
                  </FieldRow>
                  <FieldRow icon="money" label="Pet fee">
                    <MoneyField
                      value={s.default_pet_fee}
                      format={formatMoney}
                      onSave={(v) => save("default_pet_fee", v)}
                    />
                  </FieldRow>
                  <FieldRow icon="clock" label="Check-in">
                    <TextField
                      value={s.default_check_in_time}
                      onSave={(v) => save("default_check_in_time", v)}
                    />
                  </FieldRow>
                  <FieldRow icon="clock" label="Check-out">
                    <TextField
                      value={s.default_check_out_time}
                      onSave={(v) => save("default_check_out_time", v)}
                    />
                  </FieldRow>
                </Card>
                <p className="mt-3 text-[12px] text-muted">
                  Reservation rent is prorated as{" "}
                  <span className="text-ink">
                    nights × (monthly rent ÷ {s.rent_days_basis})
                  </span>{" "}
                  + cleaning + pet. New properties inherit these fee and time
                  defaults.
                </p>
              </>
            ),
          },
          {
            id: "entities",
            label: "Entities",
            content: (
              <div className="space-y-4">
                {ENTITIES.map((e) => {
                  const pref = prefs[e];
                  const color = pref?.color ?? SWATCHES[0];
                  return (
                    <Card key={e}>
                      <div className="mb-3 flex items-center gap-2">
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        <span className="text-[13px] font-medium text-ink">
                          {pref?.display_name || e}
                        </span>
                        <span className="text-[12px] text-faint">({e})</span>
                      </div>
                      <FieldRow icon="building" label="Name">
                        <TextField
                          value={pref?.display_name ?? null}
                          onSave={(v) =>
                            saveEntity(e, { display_name: v || e })
                          }
                        />
                      </FieldRow>
                      <FieldRow icon="tag" label="Color">
                        <div className="flex flex-wrap gap-1.5 py-1">
                          {SWATCHES.map((sw, i) => (
                            <button
                              key={sw}
                              aria-label={`Color option ${i + 1}`}
                              aria-pressed={color === sw}
                              onClick={() => saveEntity(e, { color: sw })}
                              className={`h-5 w-5 rounded-full transition-transform hover:scale-110 ${
                                color === sw
                                  ? "ring-2 ring-accent ring-offset-1"
                                  : ""
                              }`}
                              style={{ backgroundColor: sw }}
                            />
                          ))}
                        </div>
                      </FieldRow>
                      <EntityStripe
                        entity={e}
                        status={entityStripeStatus[e]}
                        onToast={setToast}
                      />
                    </Card>
                  );
                })}
              </div>
            ),
          },
          {
            id: "accounting",
            label: "Accounting & AI",
            content: (
              <Card>
                <FieldRow icon="status" label="Auto-categorize">
                  <Toggle
                    checked={s.auto_categorize}
                    onChange={(v) => save("auto_categorize", v)}
                  />
                </FieldRow>
                <FieldRow icon="tag" label="Default category">
                  <select
                    value={s.default_category}
                    onChange={(e) =>
                      save("default_category", e.target.value as Category)
                    }
                    className={SELECT}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </FieldRow>
                <FieldRow icon="building" label="Default entity">
                  <select
                    value={s.default_entity ?? ""}
                    onChange={(e) =>
                      save(
                        "default_entity",
                        (e.target.value || null) as Entity | null,
                      )
                    }
                    className={SELECT}
                  >
                    <option value="">None</option>
                    {ENTITIES.map((en) => (
                      <option key={en} value={en}>
                        {en}
                      </option>
                    ))}
                  </select>
                </FieldRow>
                <FieldRow icon="calendar" label="Fiscal year">
                  <select
                    value={s.fiscal_year_start_month}
                    onChange={(e) =>
                      save("fiscal_year_start_month", Number(e.target.value))
                    }
                    className={SELECT}
                  >
                    {MONTHS.map((mo, i) => (
                      <option key={mo} value={i + 1}>
                        Starts {mo}
                      </option>
                    ))}
                  </select>
                </FieldRow>
              </Card>
            ),
          },
          {
            id: "lease",
            label: "Lease",
            content: (
              <>
                <p className="mb-3 text-[12px] text-muted">
                  The lease agreement guests sign. Use{" "}
                  <code className="text-ink">{"{variables}"}</code> — they fill
                  from each reservation when you generate its lease.
                </p>
                <textarea
                  value={leaseDraft}
                  onChange={(e) => {
                    setLeaseDraft(e.target.value);
                    setLeaseSaved(false);
                  }}
                  rows={16}
                  className="w-full resize-y rounded-md border border-line bg-app px-3 py-2 font-mono text-[12px] leading-relaxed text-ink outline-none transition-colors focus:border-accent"
                />
                <div className="mt-2 flex items-center gap-2">
                  <button
                    onClick={async () => {
                      try {
                        await updateLeaseTemplate(leaseDraft);
                        setLeaseSaved(true);
                        setToast("Lease template saved.");
                      } catch {
                        setToast("Couldn't save the lease template.");
                      }
                    }}
                    disabled={leaseSaved}
                    className="btn btn-primary disabled:opacity-50"
                  >
                    Save template
                  </button>
                  {!leaseSaved && (
                    <span className="text-[12px] text-faint">Unsaved changes</span>
                  )}
                </div>
                <p className="mt-3 text-[12px] text-muted">
                  Variables:{" "}
                  {EMAIL_VARIABLES.map((v) => `{${v.token}}`).join(", ")}
                </p>
                <details className="mt-3 [&_summary]:cursor-pointer">
                  <summary className="text-[12px] text-muted hover:text-ink">
                    Preview with sample data
                  </summary>
                  <pre className="card mt-2 max-h-80 overflow-auto whitespace-pre-wrap p-4 font-sans text-[12px] leading-relaxed text-ink">
                    {renderTemplate(leaseDraft, SAMPLE_CONTEXT)}
                  </pre>
                </details>
              </>
            ),
          },
        ]}
      />
      {ffLiveUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-surface shadow-pop">
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <div className="text-[13px] text-ink">
                Log into Furnished Finder below, then click{" "}
                <span className="font-medium">I&apos;m logged in</span>.
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={finishFf}
                  disabled={ffBusy}
                  className="btn btn-primary disabled:opacity-50"
                >
                  {ffBusy ? "Saving…" : "I'm logged in"}
                </button>
                <button
                  onClick={() => setFfLiveUrl(null)}
                  className="rounded-md border border-line px-2.5 py-1 text-[12px] text-muted hover:text-ink"
                >
                  Cancel
                </button>
              </div>
            </div>
            <iframe
              src={ffLiveUrl}
              title="Furnished Finder login"
              className="flex-1 border-0"
              sandbox="allow-forms allow-scripts allow-same-origin allow-popups"
              allow="clipboard-read; clipboard-write"
            />
          </div>
        </div>
      )}
      <RecordToast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

function Card({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`card p-4${className ? ` ${className}` : ""}`}>{children}</div>;
}

function EntityStripe({
  entity,
  status,
  onToast,
}: {
  entity: Entity;
  status?: { secret: boolean; webhook: boolean };
  onToast: (m: string) => void;
}) {
  const [sk, setSk] = useState("");
  const [wh, setWh] = useState("");
  const field =
    "mt-1 w-full rounded-sm border border-line-strong bg-surface px-2.5 py-1.5 text-[13px] text-ink shadow-card outline-none transition-colors focus:border-accent";

  async function save(
    key: "stripe_secret_key" | "stripe_webhook_secret",
    value: string,
    clear: () => void,
  ) {
    if (!value.trim()) return;
    try {
      await updateEntityStripe(entity, { [key]: value });
      clear();
      onToast(
        `Saved ${entity} Stripe ${key === "stripe_secret_key" ? "key" : "webhook secret"}.`,
      );
    } catch (e) {
      onToast("Couldn't save the Stripe key.");
      console.error(e);
    }
  }

  return (
    <div className="mt-3 border-t border-line pt-3">
      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
        Stripe account
      </div>
      <div className="mb-2 text-[12px]">
        <span className={status?.secret ? "text-income" : "text-muted"}>
          {status?.secret ? "● Secret key set" : "○ No secret key"}
        </span>
        <span className="mx-2 text-faint">·</span>
        <span className={status?.webhook ? "text-income" : "text-muted"}>
          {status?.webhook ? "● Webhook set" : "○ No webhook secret"}
        </span>
      </div>
      <input
        type="password"
        autoComplete="off"
        value={sk}
        onChange={(ev) => setSk(ev.target.value)}
        onBlur={() => save("stripe_secret_key", sk, () => setSk(""))}
        placeholder="Secret key (sk_live_…) — blank keeps current"
        className={field}
      />
      <input
        type="password"
        autoComplete="off"
        value={wh}
        onChange={(ev) => setWh(ev.target.value)}
        onBlur={() => save("stripe_webhook_secret", wh, () => setWh(""))}
        placeholder="Webhook signing secret (whsec_…)"
        className={field}
      />
    </div>
  );
}

function Toggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
        checked ? "bg-accent" : "bg-line-strong"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-surface shadow-card transition-transform ${
          checked ? "translate-x-4" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}
