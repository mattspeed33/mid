"use server";

import Anthropic from "@anthropic-ai/sdk";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import { getSettings } from "@/actions/settings";
import { CATEGORY_GUIDANCE, PAYEE_EXAMPLES } from "@/lib/schedule-e";
import {
  CATEGORIES,
  type Category,
  type ParsedTxn,
  type Property,
  type ReviewRow,
} from "@/lib/types";

const MODEL = "claude-sonnet-4-6";

const apiKey = process.env.ANTHROPIC_API_KEY;

// JSON-schema for structured output: one suggestion per transaction.
function buildSchema() {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      results: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            index: { type: "integer" },
            category: { type: "string", enum: [...CATEGORIES] },
            property_id: {
              // Either one of the known property ids, or null when unsure /
              // not property-specific (e.g. a transfer). We do NOT put the ids
              // in an `enum` here: the API rejects a null literal inside an
              // enum alongside a ["string","null"] type. The valid ids are
              // listed in the system prompt, and categorize() validates the
              // returned id against the real set (nulling anything unknown).
              type: ["string", "null"],
            },
          },
          required: ["index", "category", "property_id"],
        },
      },
    },
    required: ["results"],
  };
}

function systemPrompt(properties: Property[]): string {
  const categoryLines = (Object.keys(CATEGORY_GUIDANCE) as Category[])
    .map((c) => `- ${c}: ${CATEGORY_GUIDANCE[c]}`)
    .join("\n");

  const propertyLines = properties.length
    ? properties
        .map(
          (p) =>
            `- id=${p.id} | ${p.name} | ${p.address ?? "no address"} | ${p.entity}`,
        )
        .join("\n")
    : "(no properties defined yet — set property_id to null for every row)";

  return [
    "You categorize bank transactions for a landlord filing IRS Schedule E.",
    "For each transaction, choose exactly one category and map it to the most likely property (or null).",
    "",
    "CATEGORIES:",
    categoryLines,
    "",
    "PAYEE HINTS:",
    PAYEE_EXAMPLES,
    "",
    "PROPERTIES (use the id verbatim for property_id):",
    propertyLines,
    "",
    "RULES:",
    "- Use the transaction sign as a hint: negative = an expense, positive = Income.",
    "- Money moved between the owner's own accounts is 'Transfer' (not deductible).",
    "- Only assign a property_id when the payee or reference makes the property clear, or when exactly one property plausibly matches. When ambiguous across multiple properties, set property_id to null so the user can decide.",
    "- Return one result object per input transaction, keyed by its index.",
  ].join("\n");
}

export async function categorize(rows: ParsedTxn[]): Promise<ReviewRow[]> {
  if (rows.length === 0) return [];

  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("properties")
    .select("*")
    .eq("owner_id", owner)
    .order("name");
  if (error) throw new Error(error.message);
  const properties = (data ?? []) as Property[];
  const validPropertyIds = new Set(properties.map((p) => p.id));

  const settings = await getSettings();

  // Fall back to a safe default (income by sign, else the configured default
  // category) when Claude is unavailable or auto-categorization is off.
  const fallback = (): ReviewRow[] =>
    rows.map((r) => ({
      ...r,
      category: r.amount > 0 ? "Income" : settings.default_category,
      property_id: null,
    }));

  // Respect the Settings toggle: skip the model entirely when off.
  if (!settings.auto_categorize) return fallback();
  if (!apiKey) return fallback();

  const client = new Anthropic({ apiKey });

  const txnPayload = rows.map((r, i) => ({
    index: i,
    date: r.date,
    payee: r.payee,
    transaction_type: r.transaction_type,
    reference: r.reference,
    amount: r.amount,
  }));

  let suggestions: { index: number; category: string; property_id: string | null }[] = [];
  try {
    const message = await client.messages.create({
      model: MODEL,
      max_tokens: 16000,
      system: systemPrompt(properties),
      output_config: {
        format: {
          type: "json_schema",
          schema: buildSchema(),
        },
      },
      messages: [
        {
          role: "user",
          content:
            "Categorize these transactions and return the results array:\n" +
            JSON.stringify(txnPayload),
        },
      ],
    });

    const text = message.content.find((b) => b.type === "text");
    if (text && text.type === "text") {
      const parsed = JSON.parse(text.text) as {
        results?: typeof suggestions;
      };
      suggestions = parsed.results ?? [];
    }
  } catch (e) {
    console.error("Categorization failed, using fallback:", e);
    return fallback();
  }

  const byIndex = new Map(suggestions.map((s) => [s.index, s]));
  const allowed = new Set<string>(CATEGORIES);

  return rows.map((r, i) => {
    const s = byIndex.get(i);
    const category: Category =
      s && allowed.has(s.category)
        ? (s.category as Category)
        : r.amount > 0
          ? "Income"
          : "Other";
    const property_id =
      s?.property_id && validPropertyIds.has(s.property_id)
        ? s.property_id
        : null;
    return { ...r, category, property_id };
  });
}
