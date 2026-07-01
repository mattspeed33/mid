import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { LeaseIntake } from "@/lib/types";

// Two AI on-ramps for the lease template (Settings → Lease). Both return a lease
// `body` string using the single-brace {tokens} that renderTemplate fills per
// reservation. Same SDK + structured-output + fail-soft pattern as property-ai.ts.
//
// NOT legal advice: the output is a drafting starting point the operator reviews
// and edits before saving. The prompts say so, and the UI shows a disclaimer.

const MODEL = "claude-sonnet-4-6";
const apiKey = process.env.ANTHROPIC_API_KEY;

// The lease-relevant subset of the {token} vocabulary (excludes email-only tokens
// like {lease_link}/{stripe_checkout_link}). Passed to the model so it uses only
// placeholders renderTemplate knows how to fill.
export const LEASE_TOKENS: { token: string; label: string }[] = [
  { token: "company_name", label: "Host / company name" },
  { token: "guest_name", label: "Guest / tenant name" },
  { token: "property_name", label: "Property name" },
  { token: "property_address", label: "Property address" },
  { token: "check_in", label: "Check-in date" },
  { token: "check_out", label: "Check-out date" },
  { token: "check_in_time", label: "Check-in time" },
  { token: "check_out_time", label: "Check-out time" },
  { token: "nights", label: "Number of nights" },
  { token: "months", label: "Length in months" },
  { token: "stay_length", label: "Stay length (friendly)" },
  { token: "monthly_rent", label: "Monthly rent" },
  { token: "cleaning_fee", label: "Cleaning fee" },
  { token: "pet_fee", label: "Pet fee" },
  { token: "fees_total", label: "One-time fees total" },
  { token: "due_today", label: "Due today (first month + fees)" },
  { token: "total", label: "Total for the stay" },
  { token: "parking", label: "Parking notes" },
  { token: "house_rules", label: "House rules" },
];

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: { body: { type: "string" } },
  required: ["body"],
};

function tokenList(tokens: { token: string; label: string }[]): string {
  return tokens.map((t) => `{${t.token}} — ${t.label}`).join("\n");
}

function nonEmpty(v: string | null | undefined): string | null {
  return v && v.trim() ? v.trim() : null;
}

// Turn the questionnaire into the source-material block for the prompt.
function intakeLines(intake: LeaseIntake): string {
  const yn = (b: boolean | null) => (b == null ? "unspecified" : b ? "yes" : "no");
  const rows: [string, string | null][] = [
    ["State of operation (governing law)", nonEmpty(intake.state)],
    ["Furnishings / what's included", nonEmpty(intake.furnishings)],
    ["Pets allowed", yn(intake.petsAllowed)],
    ["Pet policy", nonEmpty(intake.petPolicy)],
    ["Smoking allowed", yn(intake.smokingAllowed)],
    ["Quiet hours", nonEmpty(intake.quietHours)],
    ["Noise rules", nonEmpty(intake.noiseRules)],
    ["Occupancy / guest limit", nonEmpty(intake.occupancyLimit)],
    ["Subletting allowed", yn(intake.subletting)],
    ["Security deposit", nonEmpty(intake.securityDeposit)],
    ["Late-payment fee", nonEmpty(intake.lateFee)],
    ["Cancellation / early-termination", nonEmpty(intake.cancellation)],
    ["Additional house rules", nonEmpty(intake.additionalRules)],
    ["Extra legal stipulations", nonEmpty(intake.legalStipulations)],
  ];
  return rows
    .filter(([, v]) => v !== null)
    .map(([k, v]) => `- ${k}: ${v}`)
    .join("\n");
}

// Draft a complete, state-aware lease template from the questionnaire.
export async function generateLeaseTemplateAI(input: {
  intake: LeaseIntake;
  companyName: string;
  tokens?: { token: string; label: string }[];
}): Promise<{ body: string } | null> {
  if (!apiKey) return null;
  const tokens = input.tokens ?? LEASE_TOKENS;

  const system = [
    "You draft a professional furnished / mid-term residential lease agreement TEMPLATE",
    "for a landlord (the Host) to reuse across bookings. Output plain text only — no markdown.",
    "",
    "This is a drafting starting point, NOT legal advice. Write a clear, even-handed lease a",
    "small operator could reasonably use, and tailor clauses to the operator's state of operation",
    "(cite it as the governing law). Do not claim legal completeness.",
    "",
    "USE ONLY these placeholder tokens where dynamic values belong, written EXACTLY as shown",
    "(single braces, lowercase). Never invent other tokens; never fill in real values:",
    tokenList(tokens),
    "",
    "Place tokens in the natural spots: parties ({company_name} as Host, {guest_name} as Guest),",
    "premises ({property_name}, {property_address}), term ({check_in}–{check_out}, {check_in_time},",
    "{check_out_time}), rent & fees ({monthly_rent}, {due_today}, {cleaning_fee}, {pet_fee}),",
    "and house rules ({house_rules}, {parking}).",
    "",
    "Cover the standard sections a furnished mid-term lease needs, incorporating the operator's",
    "answers: term; rent, fees & payment; occupancy; furnishings/inventory; utilities (state",
    "'all utilities included' unless told otherwise); house rules incl. quiet hours & noise; pets;",
    "smoking; subletting; care & maintenance; security deposit; late fees; cancellation/early",
    "termination; check-out; governing law; and a signature block. Omit a section only if it is",
    "clearly irrelevant. Number the sections. End with a signature line for the Guest and Host.",
  ].join("\n");

  const answers = intakeLines(input.intake);
  const userText = [
    `Host / company name: ${input.companyName || "the Host"}`,
    "",
    "Operator's questionnaire answers (source material — honor these):",
    answers || "(none provided — produce a sensible general furnished-rental lease)",
    "",
    "Write the full lease template as the structured object's `body`.",
  ].join("\n");

  try {
    const client = new Anthropic({ apiKey });
    const message = await client.messages.create({
      model: MODEL,
      max_tokens: 8000,
      system,
      output_config: { format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: userText }],
    });
    const text = message.content.find((b) => b.type === "text");
    if (text && text.type === "text") return JSON.parse(text.text) as { body: string };
    return null;
  } catch (e) {
    console.warn("generateLeaseTemplateAI failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

// Insert the {tokens} into an operator's own lease (uploaded PDF or pasted text),
// returning it verbatim except for the tokenized dynamic fields.
export async function tokenizeLeaseAI(input: {
  pdfBase64?: string | null;
  pastedText?: string | null;
  tokens?: { token: string; label: string }[];
}): Promise<{ body: string } | null> {
  if (!apiKey) return null;
  if (!input.pdfBase64 && !nonEmpty(input.pastedText)) return null;
  const tokens = input.tokens ?? LEASE_TOKENS;

  const system = [
    "You convert an operator's existing lease into a reusable TEMPLATE by inserting placeholder",
    "tokens where booking-specific values belong. Return the lease's full text VERBATIM except:",
    "replace the specific tenant/booking values and any blank fill-in spaces (____) with the",
    "appropriate token from the list below, written EXACTLY as shown (single braces, lowercase).",
    "",
    "Only tokenize CLEARLY dynamic fields: tenant/guest name, landlord/host or company name,",
    "property address or unit name, rent amount, dates, fees, and deposit. Leave ALL other legal",
    "wording, clause order, section numbering, and formatting UNCHANGED. Do not summarize, rewrite,",
    "add, or remove clauses. If a value isn't present, leave the surrounding text as-is. Never",
    "invent tokens outside this list. Output plain text only — no markdown, no commentary.",
    "",
    "Available tokens:",
    tokenList(tokens),
  ].join("\n");

  const content: Anthropic.ContentBlockParam[] = [];
  // Per Anthropic PDF support, the document block goes BEFORE the instruction text.
  if (input.pdfBase64) {
    content.push({
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: input.pdfBase64 },
    });
  }
  const pasted = nonEmpty(input.pastedText);
  content.push({
    type: "text",
    text: input.pdfBase64
      ? "Tokenize the attached lease PDF and return the full tokenized text as `body`."
      : `Tokenize this lease and return the full tokenized text as \`body\`:\n\n${pasted}`,
  });

  try {
    const client = new Anthropic({ apiKey });
    const message = await client.messages.create({
      model: MODEL,
      max_tokens: 8000,
      system,
      output_config: { format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content }],
    });
    const text = message.content.find((b) => b.type === "text");
    if (text && text.type === "text") return JSON.parse(text.text) as { body: string };
    return null;
  } catch (e) {
    console.warn("tokenizeLeaseAI failed:", e instanceof Error ? e.message : e);
    return null;
  }
}
