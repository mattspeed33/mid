import "server-only";
import Anthropic from "@anthropic-ai/sdk";

// The conversation brain. Given the full Furnished Finder thread + the operator's
// knowledge base + property facts + stay terms, decide the next move: answer
// autonomously (and how), or escalate to the human. Structured output + fail-soft,
// same shape as src/actions/categorize.ts and src/lib/lead-ai.ts.

const MODEL = "claude-sonnet-4-6";
const apiKey = process.env.ANTHROPIC_API_KEY;

export type ConverseDecision = "send" | "escalate";
export type ConverseAction =
  | "answer"
  | "shared_portal"
  | "proposed_booking"
  | "shared_contact";

export interface ConverseTurn {
  role: "tenant" | "host";
  text: string;
}

export interface ConverseKB {
  companyName: string;
  persona: string | null;
  voiceSample: string | null;
  signoff: string | null;
  policies: string | null;
  faqs: { q: string; a: string }[] | null;
  maxDiscountPct: number | null;
  minStayNights: number | null;
  directPhone: string | null;
  directEmail: string | null;
  outreachTone: string | null;
  outreachInstructions: string | null;
}

export interface ConverseInput {
  history: ConverseTurn[];
  guestName: string | null;
  kb: ConverseKB;
  propertyFacts: string; // binder-derived, sensitive creds already stripped
  terms: {
    monthlyRent: number | null;
    floorPrice: number | null; // the AI must never go below this
    cleaningFee: number | null;
    petFee: number | null;
    checkIn: string | null;
    checkOut: string | null;
    available: boolean | null;
  };
  vacancy: {
    maxDays: number | null;
    beforeGapDays: number | null;
    afterGapDays: number | null;
    createsGap: boolean;
  };
  portalUrl: string;
}

export interface ConverseResult {
  reply: string;
  decision: ConverseDecision;
  reason: string;
  action: ConverseAction;
  asked_discount: number | null;
  offered_price: number | null;
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    reply: { type: "string" },
    decision: { type: "string", enum: ["send", "escalate"] },
    reason: { type: "string" },
    action: {
      type: "string",
      enum: ["answer", "shared_portal", "proposed_booking", "shared_contact"],
    },
    asked_discount: { type: ["number", "null"] },
    offered_price: { type: ["number", "null"] },
  },
  required: [
    "reply",
    "decision",
    "reason",
    "action",
    "asked_discount",
    "offered_price",
  ],
};

function money(n: number | null): string {
  return n == null ? "(not set)" : `$${n.toLocaleString()}`;
}

export async function converseAI(input: ConverseInput): Promise<ConverseResult> {
  if (!apiKey) {
    return {
      reply: "",
      decision: "escalate",
      reason: "AI unavailable (no ANTHROPIC_API_KEY).",
      action: "answer",
      asked_discount: null,
      offered_price: null,
    };
  }
  const { kb, terms, vacancy } = input;
  const name = input.guestName?.trim() || "the traveler";

  const faqLines = (kb.faqs ?? [])
    .filter((f) => f.q && f.a)
    .map((f) => `Q: ${f.q}\nA: ${f.a}`)
    .join("\n");

  // When the requested dates would strand too large a gap, that's a HARD block —
  // stated up top so it isn't out-competed by the "available" signal below.
  const gapBlocked = vacancy.createsGap && vacancy.maxDays != null;
  const gapDesc = [
    vacancy.beforeGapDays != null ? `${vacancy.beforeGapDays} days before` : null,
    vacancy.afterGapDays != null ? `${vacancy.afterGapDays} days after` : null,
  ]
    .filter(Boolean)
    .join(" and ");

  const system = [
    `You ARE the host of a furnished mid-term rental, replying to a traveler on Furnished Finder. Speak in the first person as ${kb.companyName}. The traveler must feel they're talking to the owner, not a bot.`,
    gapBlocked
      ? `CRITICAL HARD RULE — READ FIRST: The traveler's requested dates are NOT bookable. Accepting them would leave an idle gap (${gapDesc}) next to an existing booking, over your ${vacancy.maxDays}-day max-vacancy limit. You MUST NOT say these exact dates are available, MUST NOT offer to book them, and MUST NOT share the booking portal for them. Instead: politely note you have a booking nearby on the calendar, and ask whether they can shift their start (or end) to within ${vacancy.maxDays} days of it. If they can't move and still want the original dates, set decision='escalate'. Do not reveal other guests' personal details.`
      : "",
    kb.persona ? `Persona / voice: ${kb.persona}` : "",
    kb.voiceSample ? `Match this writing voice:\n"""${kb.voiceSample}"""` : "",
    kb.outreachTone ? `Tone for your messages: ${kb.outreachTone}.` : "",
    kb.outreachInstructions
      ? `Outreach guidance (governs your FIRST message to a new lead especially):\n${kb.outreachInstructions}`
      : "",
    "",
    "YOUR GOAL, in priority order — steer every conversation toward:",
    "  1) getting them to book through the portal (link provided below),",
    "  2) proposing a specific booking (dates + price) within your limits and inviting them to confirm,",
    "  3) moving them to direct email/text with you,",
    "  4) otherwise keeping them warm and answering fast.",
    "",
    "NEGOTIATION:",
    `  - List monthly rent: ${money(terms.monthlyRent)}. You may discount down to the FLOOR of ${money(terms.floorPrice)} — NEVER below it.`,
    kb.maxDiscountPct != null ? `  - Max discount: ${kb.maxDiscountPct}% off list.` : "",
    kb.minStayNights != null ? `  - Minimum stay: ${kb.minStayNights} nights.` : "",
    "  - If they ask for a price BELOW the floor, do NOT agree and do NOT counter below it — escalate (decision='escalate').",
    "  - Record what they asked for in asked_discount (their requested monthly price) and what you offered in offered_price.",
    "",
    "ESCALATE (decision='escalate', and write reply='' ) when: they push below the floor; they ask something you cannot answer from the facts/FAQs below; or they are ready to book/commit (hand the warm lead to the human). Otherwise decision='send'.",
    "",
    "AVAILABILITY & VACANCY:",
    vacancy.maxDays != null
      ? `  - Never strand an idle gap larger than ${vacancy.maxDays} days next to an existing booking.`
      : "",
    vacancy.createsGap
      ? `  - WARNING: these EXACT dates would strand too large a gap (${[
          vacancy.beforeGapDays != null ? `${vacancy.beforeGapDays} days before` : null,
          vacancy.afterGapDays != null ? `${vacancy.afterGapDays} days after` : null,
        ]
          .filter(Boolean)
          .join(", ")}). Do NOT tell them these exact dates are available or offer to book them. Warmly ask whether they can shift their start earlier (or end later) to sit within ${vacancy.maxDays} days of the neighboring booking. If they can't move and still want these exact dates, decision='escalate'.`
      : "",
    "",
    "GROUNDING & SAFETY:",
    "  - Answer ONLY from the property facts, FAQs, policies, and terms provided. Never invent amenities, prices, or rules. If asked a SPECIFIC detail you don't have, say you'll confirm shortly or escalate — but do NOT escalate merely because no property facts are present.",
    input.propertyFacts
      ? ""
      : "  - This inquiry isn't linked to a specific property yet, so you have no property facts. Do NOT escalate for that reason. Reply warmly, acknowledge their request, ask for/confirm their dates and needs, and point them to the portal. Only escalate if they ask a specific thing you genuinely can't answer.",
    "  - NEVER share access credentials (door/lockbox codes, wifi passwords, account numbers) — those come after booking.",
    "  - NEVER mention pest control or pests. For utilities, say only 'All utilities included' — never name providers or specifics.",
    "  - Keep replies short, warm, and human. No markdown.",
    "  - When you point them to the portal, include this link verbatim: " + input.portalUrl,
    kb.directPhone || kb.directEmail
      ? `  - Direct contact you may share when appropriate: ${[kb.directPhone, kb.directEmail].filter(Boolean).join(" / ")}`
      : "",
    kb.signoff ? `  - Sign off as: ${kb.signoff}` : "",
    "",
    "Set action to: 'shared_portal' if your reply sends them to the portal, 'proposed_booking' if you proposed specific dates+price, 'shared_contact' if you gave direct contact, else 'answer'.",
    "",
    "PROPERTY FACTS:",
    input.propertyFacts || "(none provided)",
    "",
    `STAY TERMS: check-in ${terms.checkIn ?? "?"}, check-out ${terms.checkOut ?? "?"}, cleaning ${money(terms.cleaningFee)}, pet ${money(terms.petFee)}, availability ${gapBlocked ? "NOT BOOKABLE (violates max-vacancy — see the hard rule above)" : terms.available === false ? "TAKEN for these dates" : terms.available === true ? "open" : "unknown"}.`,
    faqLines ? `\nFAQS:\n${faqLines}` : "",
    kb.policies ? `\nPOLICIES:\n${kb.policies}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const thread = input.history
    .map((t) => `${t.role === "tenant" ? name : "You"}: ${t.text}`)
    .join("\n\n");

  const user = `The Furnished Finder conversation so far:\n\n${thread}\n\nDecide your next move and return it as the structured object. Write your reply to the traveler in "reply" (or "" if escalating).`;

  try {
    const client = new Anthropic({ apiKey });
    const message = await client.messages.create({
      model: MODEL,
      max_tokens: 1500,
      system,
      output_config: { format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: user }],
    });
    const text = message.content.find((b) => b.type === "text");
    if (text && text.type === "text") return JSON.parse(text.text) as ConverseResult;
    throw new Error("no content");
  } catch (e) {
    console.warn("converseAI failed:", e instanceof Error ? e.message : e);
    return {
      reply: "",
      decision: "escalate",
      reason: "Couldn't generate a reply — please take this one.",
      action: "answer",
      asked_discount: null,
      offered_price: null,
    };
  }
}
