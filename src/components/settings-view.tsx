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
import { disconnectSlackAction, startSlackConnect } from "@/actions/slack";
import { previewFirstResponse } from "@/actions/leads";
import {
  FieldRow,
  MoneyField,
  NumberField,
  RecordToast,
  Tabs,
  TextField,
} from "@/components/record-view";
import { LeaseComposer } from "@/components/lease-composer";
import { Toggle } from "@/components/toggle";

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
  webhookUrl,
  slack,
  slackUrls,
}: {
  settings: Settings;
  entityPrefs: EntityPref[];
  emailKeyConfigured: boolean;
  platformSender: string | null;
  gmail: { connected: boolean; email: string | null; configured: boolean };
  leaseBody: string;
  entityStripeStatus: Record<string, { secret: boolean; webhook: boolean }>;
  webhookUrl: string;
  slack: {
    connected: boolean;
    teamName: string | null;
    channelName: string | null;
    configured: boolean;
  };
  // Resolved server-side from the request host, so the operator copies the URL
  // for whatever deployment they're actually looking at.
  slackUrls: { redirect: string; interactivity: string };
}) {
  const [s, setS] = useState(settings);
  const [gmailBusy, setGmailBusy] = useState(false);
  const [slackBusy, setSlackBusy] = useState(false);
  const [voice, setVoice] = useState(settings.ai_voice_sample ?? "");
  const [signoff, setSignoff] = useState(settings.ai_signoff ?? "");
  const [outreachTone, setOutreachTone] = useState(settings.outreach_tone ?? "");
  const [outreachInstructions, setOutreachInstructions] = useState(
    settings.outreach_instructions ?? "",
  );
  const [preview, setPreview] = useState<{ subject: string; body: string } | null>(
    null,
  );
  const [previewing, setPreviewing] = useState(false);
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

  async function connectSlack() {
    setSlackBusy(true);
    const res = await startSlackConnect();
    if (res.url) {
      window.location.href = res.url; // off to Slack consent
    } else {
      setToast(res.error || "Couldn't start the Slack connect.");
      setSlackBusy(false);
    }
  }

  async function disconnectSlack() {
    setSlackBusy(true);
    try {
      await disconnectSlackAction();
      window.location.reload();
    } catch {
      setToast("Couldn't disconnect Slack.");
      setSlackBusy(false);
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
    <div className="terra-fade mx-auto max-w-4xl px-10 pb-20 pt-9">
      <div className="eyebrow flex items-center justify-between">
        <span>Nº 10 · Settings</span>
        <span>Business defaults</span>
      </div>
      <h1 className="mb-1 mt-3.5 font-serif text-[32px] font-semibold">Settings</h1>
      <p className="mb-5 text-[15px] text-muted">
        Business defaults that the rest of the app reads from.
      </p>

      <Tabs
        idBase="settings"
        orientation="vertical"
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
                {/* Furnished Finder runs entirely over email now. */}
                <div className="card mb-3 p-4 text-[13px]">
                  <div className="font-medium text-ink">Furnished Finder</div>
                  <p className="mt-1 text-[12px] text-muted">
                    {gmail.connected ? (
                      <>
                        <span className="text-income">● Connected via Gmail</span>{" "}
                        ({gmail.email}). New Furnished Finder messages are read from
                        your inbox and the AI replies by email as you.
                      </>
                    ) : (
                      <>
                        Furnished Finder works over email: connect your Gmail (the
                        address on your FF account) in the{" "}
                        <span className="font-medium text-ink">Email</span> tab. We
                        read new FF messages and the AI replies by email as you.
                      </>
                    )}
                  </p>
                </div>

                <p className="mb-3 text-[12px] text-muted">
                  How far the AI goes on every lead — first outreach and replies
                  alike. It always enriches and scores; this sets what it does next.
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
                      <option value="manual">Off — score only, I write</option>
                      <option value="review">Review — AI drafts, I approve</option>
                      <option value="auto">Autopilot — AI sends on its own</option>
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

                {/* Subordinate to Autopilot: send vs draft the FIRST cold touch. */}
                <Card className="mt-3">
                  <FieldRow
                    icon="status"
                    label="Auto-send the first outreach to new leads"
                  >
                    <Toggle
                      checked={s.auto_outreach}
                      disabled={s.lead_autonomy !== "auto"}
                      onChange={(v) => save("auto_outreach", v)}
                    />
                  </FieldRow>
                  <p className="mt-1 mb-3 text-[12px] text-muted">
                    {s.lead_autonomy === "auto"
                      ? "On Autopilot, a brand-new housing request gets the AI's first email automatically. Turn this off to draft just that first outreach for your review — replies still send on their own."
                      : "Only applies on Autopilot. On Review the AI already drafts the first outreach for your approval."}
                  </p>
                  <div className="text-[13px] font-medium text-ink">
                    Outreach tone
                  </div>
                  <input
                    value={outreachTone}
                    onChange={(e) => setOutreachTone(e.target.value)}
                    onBlur={() => save("outreach_tone", outreachTone || null)}
                    placeholder="e.g. Warm, concise, and professional"
                    className={`${SELECT} mt-1 w-full`}
                  />
                  <div className="mt-3 text-[13px] font-medium text-ink">
                    What a good outreach looks like
                  </div>
                  <p className="mb-2 text-[12px] text-muted">
                    Guidance the AI follows on first contact — what to mention,
                    what to ask, how long, and the call to action.
                  </p>
                  <textarea
                    value={outreachInstructions}
                    onChange={(e) => setOutreachInstructions(e.target.value)}
                    onBlur={() =>
                      save("outreach_instructions", outreachInstructions || null)
                    }
                    rows={4}
                    placeholder="e.g. Open by name, note the property fits their dates and area, mention 1–2 standout amenities, keep it under 120 words, and end by inviting them to book via the portal link."
                    className="w-full resize-y rounded-md border border-line bg-app px-3 py-2 text-[13px] leading-relaxed text-ink outline-none transition-colors focus:border-accent"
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
                <StripeWebhookHelp webhookUrl={webhookUrl} onToast={setToast} />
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
              <LeaseComposer leaseBody={leaseBody} leaseIntake={s.lease_intake} />
            ),
          },
          {
            id: "slack",
            label: "Slack",
            content: (
              <SlackSettings
                slack={slack}
                urls={slackUrls}
                busy={slackBusy}
                onConnect={connectSlack}
                onDisconnect={disconnectSlack}
                onToast={setToast}
              />
            ),
          },
        ]}
      />
      <RecordToast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

// What the Slack app needs to know about us, and what we need from it. Both
// URLs are resolved server-side from the request host so they're correct for
// whatever deployment is open — same reason StripeWebhookHelp does it.
const SLACK_EVENTS = [
  "New lead captured",
  "Guest replies",
  "Booking request submitted",
  "Payment received, scheduled, or failed",
];

function SlackSettings({
  slack,
  urls,
  busy,
  onConnect,
  onDisconnect,
  onToast,
}: {
  slack: {
    connected: boolean;
    teamName: string | null;
    channelName: string | null;
    configured: boolean;
  };
  urls: { redirect: string; interactivity: string };
  busy: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onToast: (m: string) => void;
}) {
  return (
    <div className="space-y-3">
      <Card>
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
          Workspace
        </div>
        {slack.connected ? (
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px] text-muted">
              <span className="text-income">●</span> Connected to{" "}
              <span className="text-ink">{slack.teamName ?? "your workspace"}</span>
              {slack.channelName ? (
                <>
                  {" "}
                  — posting to{" "}
                  <span className="text-ink">#{slack.channelName}</span>
                </>
              ) : null}
            </span>
            <button
              onClick={onDisconnect}
              disabled={busy}
              className="shrink-0 rounded-md border border-line px-2.5 py-1 text-[12px] text-muted transition-colors hover:text-ink disabled:opacity-50"
            >
              Disconnect
            </button>
          </div>
        ) : slack.configured ? (
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px] text-muted">
              Get a message when something happens, and answer booking requests
              without opening the app. You pick the channel during install.
            </span>
            <button
              onClick={onConnect}
              disabled={busy}
              className="shrink-0 rounded-md bg-accent px-2.5 py-1 text-[12px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {busy ? "Connecting…" : "Add to Slack"}
            </button>
          </div>
        ) : (
          <p className="text-[12.5px] leading-relaxed text-muted">
            Slack isn&apos;t configured yet. It needs{" "}
            <code className="text-ink">SLACK_CLIENT_ID</code>,{" "}
            <code className="text-ink">SLACK_CLIENT_SECRET</code> and{" "}
            <code className="text-ink">SLACK_SIGNING_SECRET</code> set on the
            deployment — see the setup steps below.
          </p>
        )}

        <p className="mt-3 border-t border-line pt-3 text-[12px] leading-relaxed text-muted">
          You&apos;ll be notified about: {SLACK_EVENTS.join(" · ")}. Anyone who
          can see the channel can press the buttons, so use a private channel if
          that matters.
        </p>
      </Card>

      <Card>
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
          Setting up the Slack app
        </div>
        <p className="text-[12.5px] leading-relaxed text-muted">
          One-time, at{" "}
          <span className="text-ink">api.slack.com/apps → Create New App</span>.
          Paste the two URLs below into it, then put the app&apos;s Client ID,
          Client Secret and Signing Secret on this deployment as environment
          variables.
        </p>

        <CopyRow
          label="OAuth redirect URL"
          hint="OAuth & Permissions → Redirect URLs"
          value={urls.redirect}
          onToast={onToast}
        />
        <CopyRow
          label="Interactivity request URL"
          hint="Interactivity & Shortcuts → turn on, then Request URL"
          value={urls.interactivity}
          onToast={onToast}
        />

        <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
          Bot token scopes: <code className="text-ink">chat:write</code>,{" "}
          <code className="text-ink">chat:write.public</code>,{" "}
          <code className="text-ink">incoming-webhook</code>. Slack requires
          https for both URLs, so a local dev server needs a tunnel.
        </p>
      </Card>
    </div>
  );
}

function CopyRow({
  label,
  hint,
  value,
  onToast,
}: {
  label: string;
  hint: string;
  value: string;
  onToast: (m: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-3">
      <div className="text-[12px] font-medium text-ink">{label}</div>
      <div className="text-[11.5px] text-muted">{hint}</div>
      <div className="mt-1.5 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-sm border border-line-strong bg-surface px-2 py-1.5 text-[12px] text-ink">
          {value}
        </code>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            } catch {
              onToast("Couldn't copy — select the URL and copy it manually.");
            }
          }}
          className="shrink-0 text-[12px] font-medium text-accent transition-opacity hover:opacity-80"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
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

// The events the webhook route actually handles. Listed verbatim so the operator
// selects the right ones in Stripe instead of guessing or subscribing to all.
const STRIPE_EVENTS = [
  "checkout.session.completed",
  "invoice.paid",
  "invoice.payment_failed",
];

// Sits once above the entity cards, not inside each one: the endpoint URL is
// identical for every entity, and repeating it per card reads as though they
// might differ. What *is* per-entity — the secret key and signing secret — stays
// on the card it belongs to.
function StripeWebhookHelp({
  webhookUrl,
  onToast,
}: {
  webhookUrl: string;
  onToast: (m: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      onToast("Couldn't copy — select the URL and copy it manually.");
    }
  }

  return (
    <Card>
      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
        Stripe webhook
      </div>
      <p className="text-[12.5px] leading-relaxed text-muted">
        Each entity below can bill through its own Stripe account. To connect
        one: in Stripe open{" "}
        <span className="text-ink">Developers → Webhooks → Add endpoint</span>,
        paste this URL, select the events listed below, then put the signing
        secret Stripe hands back into that entity&apos;s{" "}
        <span className="text-ink">Webhook signing secret</span> field.
      </p>

      <div className="mt-2.5 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-sm border border-line-strong bg-surface px-2 py-1.5 text-[12px] text-ink">
          {webhookUrl}
        </code>
        <button
          type="button"
          onClick={copyUrl}
          className="shrink-0 text-[12px] font-medium text-accent transition-opacity hover:opacity-80"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>

      <p className="mt-2.5 text-[11.5px] leading-relaxed text-muted">
        Events to select:{" "}
        {STRIPE_EVENTS.map((ev, i) => (
          <span key={ev}>
            <code className="text-ink">{ev}</code>
            {i < STRIPE_EVENTS.length - 1 ? ", " : ""}
          </span>
        ))}
      </p>
      <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
        The URL is the same for every entity — that&apos;s expected. Each Stripe
        account still needs its own endpoint, because the signing secret is what
        matches an incoming payment back to the right entity. An entity with no
        keys of its own falls back to the deployment&apos;s Stripe environment
        variables.
      </p>
    </Card>
  );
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
