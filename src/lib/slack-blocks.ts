// Block Kit builders. Pure functions — no database, no server imports — so a
// card's shape can be read at a glance and reasoned about without a request.
//
// Slack's limits, encoded here once rather than rediscovered per card:
//   section text  ≤ 3000 chars      actions elements ≤ 5
//   blocks/message ≤ 50             action_id       ≤ 255
// Every card also carries a top-level `text` fallback — that string is what the
// mobile push notification and the notification list actually show.

export type Block = Record<string, unknown>;

export interface Card {
  blocks: Block[];
  text: string;
}

/* ---------- action ids ---------- */
// The verb lives in action_id and the record id in value, so nothing has to be
// parsed out of a composite string. Tenancy is NEVER read from either — the
// owner comes from the signed team_id, and every query re-scopes by it.
export const ACTIONS = {
  approveRequest: "approve_request",
  declineRequest: "decline_request",
  pauseLead: "pause_lead",
  resumeLead: "resume_lead",
  setAutonomy: "set_autonomy",
  openApp: "open_app",
} as const;

/* ---------- primitives ---------- */

const MAX_SECTION = 2900; // a little under Slack's 3000, for the markdown we add

export function truncate(s: string, max = 600): string {
  const t = s.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1).trimEnd()}…`;
}

function mrkdwn(text: string): Block {
  return { type: "section", text: { type: "mrkdwn", text: truncate(text, MAX_SECTION) } };
}

function header(text: string): Block {
  // plain_text only, and Slack hard-truncates at 150.
  return { type: "header", text: { type: "plain_text", text: truncate(text, 150), emoji: true } };
}

function context(...lines: string[]): Block {
  return {
    type: "context",
    elements: [{ type: "mrkdwn", text: truncate(lines.filter(Boolean).join("  ·  "), MAX_SECTION) }],
  };
}

// Two-column field grid. Slack allows 10 fields; pairs render side by side.
function fields(pairs: [string, string | null | undefined][]): Block | null {
  const usable = pairs.filter(([, v]) => v != null && v !== "").slice(0, 10);
  if (usable.length === 0) return null;
  return {
    type: "section",
    fields: usable.map(([k, v]) => ({ type: "mrkdwn", text: `*${k}*\n${truncate(String(v), 200)}` })),
  };
}

function quote(body: string): Block {
  // Prefix every line, or Slack only quotes the first.
  return mrkdwn(truncate(body).split("\n").map((l) => `> ${l}`).join("\n"));
}

function button(opts: {
  text: string;
  actionId: string;
  value?: string;
  url?: string;
  style?: "primary" | "danger";
  confirm?: { title: string; text: string; confirm: string };
}): Block {
  const b: Block = {
    type: "button",
    text: { type: "plain_text", text: opts.text, emoji: true },
    action_id: opts.actionId,
  };
  if (opts.value) b.value = opts.value;
  if (opts.url) b.url = opts.url;
  if (opts.style) b.style = opts.style;
  if (opts.confirm) {
    b.confirm = {
      title: { type: "plain_text", text: opts.confirm.title },
      text: { type: "mrkdwn", text: opts.confirm.text },
      confirm: { type: "plain_text", text: opts.confirm.confirm },
      deny: { type: "plain_text", text: "Cancel" },
    };
  }
  return b;
}

function actions(...elements: (Block | null)[]): Block {
  return { type: "actions", elements: elements.filter(Boolean).slice(0, 5) };
}

function openButton(url: string, label = "Open in app"): Block {
  return button({ text: label, actionId: ACTIONS.openApp, url });
}

// AI pause/resume renders as whichever action is available, never both.
function aiButton(leadId: string, autoEngage: boolean): Block {
  return autoEngage
    ? button({ text: "Pause AI", actionId: ACTIONS.pauseLead, value: leadId })
    : button({ text: "Resume AI", actionId: ACTIONS.resumeLead, value: leadId });
}

/* ---------- card builders ---------- */

export interface LeadCardInput {
  leadId: string;
  guestName: string | null;
  source: string;
  propertyName: string | null;
  dates: string | null;
  inquiry: string | null;
  score: number | null;
  tier: string | null;
  autoEngage: boolean;
  aiState: string | null;
  url: string;
}

export function newLeadCard(i: LeadCardInput): Card {
  const name = i.guestName || "A guest";
  const blocks: Block[] = [
    header(`✨ New lead · ${name}`),
    fields([
      ["Property", i.propertyName ?? "Unassigned"],
      ["Dates", i.dates ?? "Not given"],
      ["Source", i.source],
      ["Score", i.score != null ? `${i.tier ?? "—"}-tier · ${i.score}` : "Scoring…"],
    ]),
    i.inquiry ? quote(i.inquiry) : null,
    i.aiState ? context(i.aiState) : null,
    actions(aiButton(i.leadId, i.autoEngage), openButton(i.url, "Open lead")),
  ].filter(Boolean) as Block[];
  return { blocks, text: `New lead — ${name}${i.propertyName ? ` · ${i.propertyName}` : ""}` };
}

export interface MessageCardInput {
  leadId: string;
  guestName: string | null;
  body: string;
  propertyName: string | null;
  autoEngage: boolean;
  aiState: string | null;
  url: string;
}

export function inboundMessageCard(i: MessageCardInput): Card {
  const name = i.guestName || "A guest";
  const blocks: Block[] = [
    header(`💬 ${name} replied`),
    quote(i.body),
    context(i.propertyName ?? "No property yet", i.aiState ?? ""),
    actions(aiButton(i.leadId, i.autoEngage), openButton(i.url, "Open conversation")),
  ].filter(Boolean) as Block[];
  return { blocks, text: `${name}: ${truncate(i.body, 140)}` };
}

export interface RequestCardInput {
  requestId: string;
  guestName: string | null;
  propertyName: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: number | null;
  pet: boolean;
  quotedTotal: string | null;
  message: string | null;
  url: string;
}

export function bookingRequestCard(i: RequestCardInput): Card {
  const name = i.guestName || "A guest";
  const blocks: Block[] = [
    header(`📅 Booking request · ${i.propertyName}`),
    fields([
      ["Guest", name],
      ["Dates", `${i.checkIn} → ${i.checkOut} · ${i.nights} night${i.nights === 1 ? "" : "s"}`],
      ["Guests", i.guests != null ? String(i.guests) : "Not given"],
      ["Pet", i.pet ? "Yes" : "No"],
      ["Quoted", i.quotedTotal ?? "—"],
    ]),
    i.message ? quote(i.message) : null,
    actions(
      button({
        text: "Approve",
        actionId: ACTIONS.approveRequest,
        value: i.requestId,
        style: "primary",
        confirm: {
          title: "Approve this booking?",
          text: `Creates the reservation for ${name}, ${i.checkIn} → ${i.checkOut}, and sends the lease, payment link and details form.`,
          confirm: "Approve",
        },
      }),
      button({ text: "Decline", actionId: ACTIONS.declineRequest, value: i.requestId }),
      openButton(i.url, "Open request"),
    ),
  ].filter(Boolean) as Block[];
  return {
    blocks,
    text: `Booking request — ${name} · ${i.propertyName} · ${i.checkIn} → ${i.checkOut}`,
  };
}

export type PaymentKind = "scheduled" | "received" | "failed";

export interface PaymentCardInput {
  kind: PaymentKind;
  guestName: string | null;
  propertyName: string | null;
  detail: string;
  url: string;
}

export function paymentCard(i: PaymentCardInput): Card {
  const icon = i.kind === "failed" ? "🔴" : i.kind === "received" ? "💰" : "💳";
  const name = i.guestName || "Guest";
  const blocks: Block[] = [
    header(`${icon} ${i.detail}`),
    context(name, i.propertyName ?? ""),
    actions(openButton(i.url, "Open reservation")),
  ];
  return { blocks, text: `${i.detail} — ${name}` };
}

/* ---------- terminal / updated states ---------- */

// Rewrite a card after a button was pressed. Keeps everything above the actions
// row and swaps the actions for a result line, so the card reads as a record of
// what happened rather than an offer that's no longer valid.
export function settledCard(
  original: Block[],
  resultLine: string,
  trailing?: Block[],
): Card {
  const kept = stripActions(original);
  return {
    blocks: [...kept, context(resultLine), ...(trailing ?? [])],
    text: resultLine,
  };
}

export function stripActions(blocks: Block[]): Block[] {
  return blocks.filter((b) => b.type !== "actions");
}

// The optimistic ack: same card, no buttons, a "working on it" line. Returned
// inline as the 200 body so the buttons vanish within ~100ms.
export function pendingCard(original: Block[], line: string): Card {
  return { blocks: [...stripActions(original), context(line)], text: line };
}

export function openOnlyCard(original: Block[], resultLine: string, url: string, label: string): Card {
  return {
    blocks: [...stripActions(original), context(resultLine), actions(openButton(url, label))],
    text: resultLine,
  };
}

/* ---------- the global AI control ---------- */

export const AUTONOMY_OPTIONS: { value: string; label: string }[] = [
  { value: "auto", label: "Autopilot — AI replies on its own" },
  { value: "review", label: "Review — AI drafts, you approve" },
  { value: "manual", label: "Off — score only, you write" },
];

export function autonomyCard(current: string, footer?: string): Card {
  const option = AUTONOMY_OPTIONS.find((o) => o.value === current) ?? AUTONOMY_OPTIONS[0];
  const asOption = (o: { value: string; label: string }) => ({
    text: { type: "plain_text", text: o.label, emoji: true },
    value: o.value,
  });
  const blocks: Block[] = [
    {
      type: "section",
      text: { type: "mrkdwn", text: "*AI autonomy*\nHow the assistant handles new leads and replies." },
      accessory: {
        type: "static_select",
        action_id: ACTIONS.setAutonomy,
        // Re-read from settings on every render, so the control can't sit here
        // claiming a mode someone already changed in the app.
        initial_option: asOption(option),
        options: AUTONOMY_OPTIONS.map(asOption),
      },
    },
  ];
  if (footer) blocks.push(context(footer));
  return { blocks, text: `AI autonomy — ${option.label}` };
}
