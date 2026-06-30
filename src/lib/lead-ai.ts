import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { htmlToText } from "@/lib/email-text";
import { ffLinks } from "@/lib/ff-parse";
import type { LeadTier } from "@/lib/types";

// AI services for the pipeline: enrich a raw inquiry, score it for MTR fit, and
// draft the operator's first response. Pure functions — no DB, no session — so
// they're trivially testable and reusable from actions and the settings preview.
// Same structured-output + fail-soft shape as src/actions/categorize.ts.

const MODEL = "claude-sonnet-4-6";
const apiKey = process.env.ANTHROPIC_API_KEY;

if (!apiKey) {
  // Surfaces the silent cause of blank/heuristic leads in the logs — without this
  // the key being unset in the deploy env just looks like "AI unavailable".
  console.warn(
    "[lead-ai] ANTHROPIC_API_KEY is not set — lead extraction/enrichment/scoring fall back to heuristics. Set it in the deploy environment.",
  );
}

function client(): Anthropic | null {
  return apiKey ? new Anthropic({ apiKey }) : null;
}

// Pull the first text block and JSON.parse it against the requested schema.
async function runJson<T>(
  c: Anthropic,
  system: string,
  user: string,
  schema: Record<string, unknown>,
): Promise<T | null> {
  const message = await c.messages.create({
    model: MODEL,
    max_tokens: 4000,
    system,
    output_config: { format: { type: "json_schema", schema } },
    messages: [{ role: "user", content: user }],
  });
  const text = message.content.find((b) => b.type === "text");
  if (text && text.type === "text") return JSON.parse(text.text) as T;
  return null;
}

// Build the model input for an FF email: readable text (so the name/message aren't
// buried in HTML markup or pushed past the truncation window) PLUS the FF links
// lifted from the raw HTML (which carry the thread URL we'd otherwise lose).
function ffEmailInput(raw: string): string {
  const links = ffLinks(raw);
  return [
    links.length
      ? `LINKS IN THE EMAIL (the 'Reply to This Message' / thread link is one of these):\n${links.join("\n")}`
      : "",
    `EMAIL TEXT:\n${htmlToText(raw).slice(0, 10000)}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/* ---------- FF email extraction ---------- */

export interface FfExtract {
  guestName: string | null;
  profession: string | null;
  propertyTitle: string | null;
  location: string | null;
  priceMonthly: number | null;
  message: string | null;
  desiredCheckIn: string | null; // ISO date
  desiredCheckOut: string | null; // ISO date
  threadUrl: string | null; // the "Reply to This Message" link — the agent opens this
}

const FF_EXTRACT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    guestName: { type: ["string", "null"] },
    profession: { type: ["string", "null"] },
    propertyTitle: { type: ["string", "null"] },
    location: { type: ["string", "null"] },
    priceMonthly: { type: ["number", "null"] },
    message: { type: ["string", "null"] },
    desiredCheckIn: { type: ["string", "null"] },
    desiredCheckOut: { type: ["string", "null"] },
    threadUrl: { type: ["string", "null"] },
  },
  required: [
    "guestName",
    "profession",
    "propertyTitle",
    "location",
    "priceMonthly",
    "message",
    "desiredCheckIn",
    "desiredCheckOut",
    "threadUrl",
  ],
};

// Robustly parse a Furnished Finder notification email (raw HTML or text) into
// structured fields. Far more reliable than regex against the templated markup,
// and it normalizes prose dates ("July 12th–August 12") to ISO. Returns null when
// the AI is unavailable so callers can fall back to the regex parser.
export async function extractFfEmailAI(
  raw: string,
  todayISO: string,
): Promise<FfExtract | null> {
  const c = client();
  if (!c) return null;

  const system = [
    "You extract structured data from a Furnished Finder 'new Traveler Message' email.",
    "The email contains: the property title and location/price, the traveler's name",
    "and stated profession, and the traveler's quoted message.",
    "- guestName: the traveler's full name (the sender), NOT the property name.",
    "- profession: the traveler's stated job/role if shown, else null.",
    "- propertyTitle / location / priceMonthly: about the listing they inquired on.",
    "- message: the traveler's actual quoted message text only (strip FF boilerplate,",
    "  'Reply to This Message', 'Responding matters', headers, footers).",
    "- desiredCheckIn / desiredCheckOut: ISO YYYY-MM-DD parsed from the message.",
    `  Today is ${todayISO}; if a year is omitted, pick the soonest date on/after today,`,
    "  and make check-out after check-in. Null if no dates are mentioned.",
    "- threadUrl: the Furnished Finder thread link — choose it from the LINKS list",
    "  (the 'Reply to This Message' button's href), else null.",
    "Never invent values. Use null for anything not present.",
  ].join("\n");

  const user = `Extract from this email:\n\n${ffEmailInput(raw)}`;

  try {
    return await runJson<FfExtract>(c, system, user, FF_EXTRACT_SCHEMA);
  } catch (e) {
    console.warn("extractFfEmailAI failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

/* ---------- "New Tenant Lead" / housing-request extraction ---------- */

export interface FfLeadExtract {
  guestName: string | null;
  profession: string | null;
  email: string | null; // the lead's DIRECT email (we reply here)
  phone: string | null;
  message: string | null;
  location: string | null; // where they're traveling to
  moveIn: string | null; // ISO
  moveOut: string | null; // ISO
  occupants: number | null;
  pets: boolean | null;
  propertyTitle: string | null; // the matched listing name, if shown
}

const FF_LEAD_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    guestName: { type: ["string", "null"] },
    profession: { type: ["string", "null"] },
    email: { type: ["string", "null"] },
    phone: { type: ["string", "null"] },
    message: { type: ["string", "null"] },
    location: { type: ["string", "null"] },
    moveIn: { type: ["string", "null"] },
    moveOut: { type: ["string", "null"] },
    occupants: { type: ["integer", "null"] },
    pets: { type: ["boolean", "null"] },
    propertyTitle: { type: ["string", "null"] },
  },
  required: [
    "guestName",
    "profession",
    "email",
    "phone",
    "message",
    "location",
    "moveIn",
    "moveOut",
    "occupants",
    "pets",
    "propertyTitle",
  ],
};

// Parse a Furnished Finder "New Tenant Lead matched your properties" / housing-
// request email. Unlike a Traveler Message, this is a no-reply email that exposes
// the lead's DIRECT contact info (email + phone) under "Stay Details", plus the
// traveler's free-text note. Returns null when the AI is unavailable.
export async function extractFfLeadAI(
  raw: string,
  todayISO: string,
): Promise<FfLeadExtract | null> {
  const c = client();
  if (!c) return null;

  const system = [
    "You extract structured data from a Furnished Finder 'New Tenant Lead' /",
    "'Housing Request' email — a traveler who submitted interest in an area.",
    "- guestName: the traveler's name.",
    "- profession: their stated role (e.g. 'Artist, Freelancer'), else null.",
    "- email / phone: the traveler's DIRECT contact, listed under Stay/Contact Details.",
    "- message: the traveler's quoted note about what they're looking for (strip FF",
    "  boilerplate, headings, and the matched-listing footer).",
    "- location: the 'Traveling to' city/area.",
    "- moveIn / moveOut: ISO YYYY-MM-DD from Move-in / Move-out.",
    `  Today is ${todayISO}; if a year is omitted, choose the soonest sensible date.`,
    "- occupants: integer if shown, else null. pets: true/false if shown, else null.",
    "- propertyTitle: the 'Your Matched Listing' name if present, else null.",
    "Never invent values; use null for anything not present.",
  ].join("\n");

  const user = `Extract from this email:\n\n${ffEmailInput(raw)}`;

  try {
    return await runJson<FfLeadExtract>(c, system, user, FF_LEAD_SCHEMA);
  } catch (e) {
    console.warn("extractFfLeadAI failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

/* ---------- enrichment ---------- */

export interface EnrichInput {
  message: string | null;
  guestName: string | null;
  desiredCheckIn?: string | null;
  desiredCheckOut?: string | null;
  source?: string | null;
  rawEmail?: string | null;
}

export interface EnrichResult {
  profession: string | null;
  employer: string | null;
  profile_summary: string;
  signals: string[];
  // Structured needs — feed the deterministic fit matrix (see lead-matrix.ts).
  // null when the inquiry doesn't state them; never invented.
  budget_monthly: number | null; // stated monthly budget, USD
  occupants: number | null; // how many people will stay
  has_pets: boolean | null; // true/false only when explicitly mentioned
  flexible_dates: boolean | null; // true if they signal move-in flexibility
}

const ENRICH_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    profession: { type: ["string", "null"] },
    employer: { type: ["string", "null"] },
    profile_summary: { type: "string" },
    signals: { type: "array", items: { type: "string" } },
    budget_monthly: { type: ["integer", "null"] },
    occupants: { type: ["integer", "null"] },
    has_pets: { type: ["boolean", "null"] },
    flexible_dates: { type: ["boolean", "null"] },
  },
  required: [
    "profession",
    "employer",
    "profile_summary",
    "signals",
    "budget_monthly",
    "occupants",
    "has_pets",
    "flexible_dates",
  ],
};

// Extract a lightweight tenant profile from the inquiry text. Phase 1 reads only
// what's in the message/email (no web lookup — that's a later enhancement).
export async function enrichLeadAI(
  input: EnrichInput,
): Promise<EnrichResult> {
  const fallback: EnrichResult = {
    profession: null,
    employer: null,
    profile_summary: "",
    signals: [],
    budget_monthly: null,
    occupants: null,
    has_pets: null,
    flexible_dates: null,
  };
  const c = client();
  if (!c || !input.message) return fallback;

  const system = [
    "You enrich mid-term-rental (30+ day furnished stay) leads for a landlord.",
    "From the inquiry text, extract what you can about the prospective tenant.",
    "Many MTR tenants are travel nurses or other traveling professionals on assignment.",
    "- profession: their job if stated or strongly implied (e.g. 'Travel Nurse'), else null.",
    "- employer: the hospital/company/assignment site if named, else null.",
    "- profile_summary: 1–2 sentences a busy landlord can skim.",
    "- signals: short factual phrases worth noting (assignment length, pets, # occupants, move date, budget).",
    "- budget_monthly: their stated monthly budget as a number (USD), else null. Convert a weekly/nightly figure to monthly only if clearly stated.",
    "- occupants: how many people will stay, as a number, else null.",
    "- has_pets: true if they mention bringing a pet, false if they explicitly say no pets, else null.",
    "- flexible_dates: true if they signal flexibility on move-in/length (e.g. 'around', 'flexible', 'give or take'), else null.",
    "Never invent facts. If something isn't in the text, leave it null / omit it.",
  ].join("\n");

  const user = [
    `Source: ${input.source ?? "unknown"}`,
    `Guest name: ${input.guestName ?? "unknown"}`,
    input.desiredCheckIn ? `Desired check-in: ${input.desiredCheckIn}` : "",
    input.desiredCheckOut ? `Desired check-out: ${input.desiredCheckOut}` : "",
    "",
    "INQUIRY:",
    input.message,
    input.rawEmail ? `\n\nRAW EMAIL:\n${input.rawEmail}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const out = await runJson<EnrichResult>(c, system, user, ENRICH_SCHEMA);
    return out ?? fallback;
  } catch (e) {
    console.warn("enrichLeadAI failed:", e instanceof Error ? e.message : e);
    return fallback;
  }
}

/* ---------- scoring ---------- */

export interface ScoreInput {
  message: string | null;
  desiredCheckIn?: string | null;
  desiredCheckOut?: string | null;
  monthlyRent?: number | null;
  enrichment?: EnrichResult | null;
  propertyAvailable?: boolean | null;
}

export interface ScoreResult {
  score: number; // 0–100
  tier: LeadTier;
  reasons: string[];
}

const SCORE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    // The Anthropic json_schema format rejects minimum/maximum on integers — we
    // clamp the score to 0–100 in code instead.
    score: { type: "integer" },
    tier: { type: "string", enum: ["A", "B", "C"] },
    reasons: { type: "array", items: { type: "string" } },
  },
  required: ["score", "tier", "reasons"],
};

function tierFromScore(score: number): LeadTier {
  if (score >= 75) return "A";
  if (score >= 50) return "B";
  return "C";
}

// Score a lead for fit (0–100, A/B/C). Strong signals: MTR-length stay (≥30d),
// a traveling-professional profile, dates that fit availability, a specific and
// serious inquiry, budget that matches the rent.
export async function scoreLeadAI(input: ScoreInput): Promise<ScoreResult> {
  const c = client();
  const fallback: ScoreResult = {
    score: 50,
    tier: "B",
    reasons: ["Scored heuristically (AI unavailable)."],
  };
  if (!c || !input.message) return fallback;

  const system = [
    "You score mid-term-rental leads for fit, 0–100, and assign a tier:",
    "A = 75–100 (strong, prioritize), B = 50–74 (worth pursuing), C = 0–49 (weak).",
    "Weight these signals:",
    "- Stay length ≥30 days is the core MTR fit; <30 days is a poor fit.",
    "- Traveling professional (travel nurse, contractor, relocation) is a strong positive.",
    "- Dates fit the property's availability (when provided).",
    "- Specific, serious, well-written inquiry beats a vague one-liner.",
    "- Stated budget at or above the monthly rent is positive.",
    "Give 2–4 concise reasons. Choose the tier consistent with the score.",
  ].join("\n");

  const user = JSON.stringify({
    inquiry: input.message,
    desired_check_in: input.desiredCheckIn ?? null,
    desired_check_out: input.desiredCheckOut ?? null,
    monthly_rent: input.monthlyRent ?? null,
    property_available: input.propertyAvailable ?? null,
    enrichment: input.enrichment ?? null,
  });

  try {
    const out = await runJson<ScoreResult>(c, system, user, SCORE_SCHEMA);
    if (!out) return fallback;
    // Clamp to 0–100 and keep the tier consistent with the score.
    const score = Math.max(0, Math.min(100, Math.round(out.score)));
    return { ...out, score, tier: tierFromScore(score) };
  } catch (e) {
    console.warn("scoreLeadAI failed:", e instanceof Error ? e.message : e);
    return fallback;
  }
}

/* ---------- first response draft ---------- */

export interface DraftInput {
  guestName: string | null;
  message: string | null;
  enrichment?: EnrichResult | null;
  voiceSample?: string | null;
  signoff?: string | null;
  portalUrl: string;
}

export interface DraftResult {
  subject: string;
  body: string;
}

const DRAFT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    subject: { type: "string" },
    body: { type: "string" },
  },
  required: ["subject", "body"],
};

// Draft the operator's first reply in their voice. `ctx` is the binder-powered
// personalization context (property name, parking, included utilities, etc.) from
// buildContext() — feed it in so the reply is specific to the unit. The single
// call-to-action is always the portal link.
export async function draftResponseAI(
  input: DraftInput,
  ctx: Record<string, string>,
): Promise<DraftResult> {
  const c = client();
  const name = input.guestName?.trim() || "there";
  const fallback: DraftResult = {
    subject: `Re: your inquiry${ctx.property_name ? ` about ${ctx.property_name}` : ""}`,
    body:
      `Hi ${name},\n\nThanks for reaching out — the place is available and I'd love to host you. ` +
      `You can see the details and get everything started here:\n\n${input.portalUrl}\n\n` +
      `${input.signoff || ctx.company_name || "Modernova"}`,
  };
  if (!c || !input.message) return fallback;

  // Only surface non-empty binder details to keep the prompt tight.
  const details = Object.entries(ctx)
    .filter(([, v]) => v && v.trim())
    .map(([k, v]) => `- ${k}: ${v}`)
    .join("\n");

  const system = [
    "You write the landlord's first reply to a mid-term-rental inquiry.",
    "Goals, in order: (1) sound human and warm, (2) answer what they asked,",
    "(3) build a little urgency, (4) drive them to the portal link as the ONE next step.",
    "Keep it short (under ~150 words). No markdown, no bullet lists — a real email.",
    "Use ONLY the property facts provided; never invent amenities or prices.",
    "Always include the portal link verbatim as the single call to action.",
    input.voiceSample
      ? `Match this person's writing voice:\n"""${input.voiceSample}"""`
      : "Use a friendly, professional, concise voice.",
    input.signoff ? `Sign off exactly as: ${input.signoff}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const user = [
    `Prospect name: ${name}`,
    `Portal link (use verbatim): ${input.portalUrl}`,
    "",
    "Their inquiry:",
    input.message,
    "",
    input.enrichment?.profile_summary
      ? `What we know about them: ${input.enrichment.profile_summary}`
      : "",
    "",
    "Property facts you may reference:",
    details || "(none provided)",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const out = await runJson<DraftResult>(c, system, user, DRAFT_SCHEMA);
    return out ?? fallback;
  } catch (e) {
    console.warn("draftResponseAI failed:", e instanceof Error ? e.message : e);
    return fallback;
  }
}
