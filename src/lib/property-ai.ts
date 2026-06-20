import "server-only";
import Anthropic from "@anthropic-ai/sdk";

// Generates Airbnb-style listing copy for a property from whatever inputs are
// available: the property facts, uploaded photos (Claude vision), pasted FF text,
// and any text imported from a FurnishedFinder URL. Same SDK + structured-output +
// fail-soft pattern as src/lib/lead-ai.ts.

const MODEL = "claude-sonnet-4-6";
const apiKey = process.env.ANTHROPIC_API_KEY;

export interface ListingImage {
  mediaType: "image/jpeg" | "image/png" | "image/gif" | "image/webp";
  base64: string;
}

export interface ListingResult {
  headline: string;
  description: string;
  amenities: string[];
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    headline: { type: "string" },
    description: { type: "string" },
    amenities: { type: "array", items: { type: "string" } },
  },
  required: ["headline", "description", "amenities"],
};

export async function generatePropertyListingAI(input: {
  facts: string;
  images?: ListingImage[];
  pastedText?: string | null;
  importedText?: string | null;
}): Promise<ListingResult | null> {
  if (!apiKey) return null;

  const system = [
    "You are a short-term-rental copywriter. Write warm, concise, trustworthy listing copy",
    "for a furnished mid-term rental, in the spirit of a great Airbnb listing.",
    "- headline: a short, inviting tagline (6–12 words). No clickbait, no emojis.",
    "- description: 2–3 short paragraphs (~120–220 words) describing the space, the feel,",
    "  the neighborhood, and who it suits. Plain text, no markdown.",
    "- amenities: a deduped list of concrete amenities (e.g. 'Fast WiFi', 'Free parking',",
    "  'In-unit laundry', 'Fully equipped kitchen').",
    "Ground EVERYTHING strictly in the inputs (facts, photos, pasted/imported text). Never",
    "invent amenities, room counts, prices, or features you cannot see or were not told.",
    "If photos are provided, you may describe what is clearly visible (light, style, layout).",
    "HARD RULES:",
    "- NEVER mention pest control, exterminators, or any pest/infestation topic — at all.",
    "- For utilities, say ONLY 'All utilities included'. Never name providers, plans, account",
    "  details, or individual utilities; in the amenities list use exactly 'All utilities included'.",
  ].join("\n");

  const textParts = [
    `PROPERTY FACTS:\n${input.facts || "(none provided)"}`,
    input.pastedText?.trim()
      ? `\nOPERATOR-PROVIDED LISTING TEXT (use as source material):\n${input.pastedText.trim()}`
      : "",
    input.importedText?.trim()
      ? `\nIMPORTED FROM FURNISHED FINDER (use as source material):\n${input.importedText.trim().slice(0, 6000)}`
      : "",
    "\nWrite the listing as the structured object.",
  ]
    .filter(Boolean)
    .join("\n");

  const content: Anthropic.ContentBlockParam[] = [
    { type: "text", text: textParts },
  ];
  for (const img of (input.images ?? []).slice(0, 20)) {
    content.push({
      type: "image",
      source: { type: "base64", media_type: img.mediaType, data: img.base64 },
    });
  }

  try {
    const client = new Anthropic({ apiKey });
    const message = await client.messages.create({
      model: MODEL,
      max_tokens: 1500,
      system,
      output_config: { format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content }],
    });
    const text = message.content.find((b) => b.type === "text");
    if (text && text.type === "text") return JSON.parse(text.text) as ListingResult;
    return null;
  } catch (e) {
    console.warn(
      "generatePropertyListingAI failed:",
      e instanceof Error ? e.message : e,
    );
    return null;
  }
}

// Extracts listing fields from raw FurnishedFinder page text (best-effort import).
export async function extractFfListingAI(
  pageText: string,
): Promise<ListingResult | null> {
  if (!apiKey) return null;
  const system = [
    "Extract listing content from the text of a FurnishedFinder property page.",
    "- headline: a short tagline drawn from the listing (6–12 words).",
    "- description: the property's description, cleaned of navigation/boilerplate.",
    "- amenities: the listed amenities as a deduped array.",
    "Use ONLY what's present in the page text. Empty string / empty array if absent.",
    "HARD RULES: never mention pest control/exterminators/pests. For utilities, output only",
    "'All utilities included' — never name providers or individual utilities.",
  ].join("\n");
  try {
    const client = new Anthropic({ apiKey });
    const message = await client.messages.create({
      model: MODEL,
      max_tokens: 1500,
      system,
      output_config: { format: { type: "json_schema", schema: SCHEMA } },
      messages: [
        { role: "user", content: `FurnishedFinder page text:\n\n${pageText.slice(0, 12000)}` },
      ],
    });
    const text = message.content.find((b) => b.type === "text");
    if (text && text.type === "text") return JSON.parse(text.text) as ListingResult;
    return null;
  } catch (e) {
    console.warn("extractFfListingAI failed:", e instanceof Error ? e.message : e);
    return null;
  }
}
