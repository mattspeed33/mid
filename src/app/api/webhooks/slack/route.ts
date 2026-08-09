import { NextResponse, after } from "next/server";
import { connectionForTeam, updateCard } from "@/lib/slack";
import { slackConfigured, verifySlackSignature } from "@/lib/slack-oauth";
import {
  ACTIONS,
  autonomyCard,
  openOnlyCard,
  pendingCard,
  settledCard,
  type Card,
} from "@/lib/slack-blocks";
import { leadUrl, requestsUrl, reservationUrl } from "@/lib/slack-notify";
import { runAsOwner } from "@/lib/trusted-owner";
import { setLeadAutonomyForOwner } from "@/lib/lead-context";
import { engageLead, pauseLead } from "@/actions/conversation";
import {
  approveBookingRequest,
  declineBookingRequest,
} from "@/actions/booking-requests";
import { logEvent } from "@/actions/events";
import type { LeadAutonomy } from "@/lib/types";

export const dynamic = "force-dynamic";

// Slack interactivity: every button press and select change lands here.
//
// Public via the /api/webhooks/(.*) matcher in proxy.ts, which means the
// signature IS the authentication — there is no session on this request. The
// order below is deliberate and load-bearing:
//
//   1. read the raw body ONCE      (req.formData() would consume it unrecoverably,
//                                   and the signature covers the raw bytes)
//   2. verify the v0 signature     (replay window checked before the HMAC)
//   3. resolve the tenant from the SIGNED team_id, never from the payload's ids
//   4. re-scope every query by that owner_id
//
// Step 3 is the whole security argument: because Slack signed the envelope,
// team.id is attested, and a forged record id can only ever address rows inside
// the installing workspace's own tenant.

// Approving runs the full booking chain (Stripe link, lease, intake, email),
// which is well past Slack's 3s interaction budget — the work happens in
// after(), so the invocation has to be allowed to outlive the response.
export const maxDuration = 60;

// Curl-able without a signature, so you can prove the route is reachable past
// Vercel Deployment Protection before wiring it into Slack. Same reason the
// resend-inbound route has one.
export async function GET() {
  return NextResponse.json({
    ok: true,
    route: "slack",
    configured: slackConfigured(),
  });
}

interface SlackAction {
  action_id?: string;
  value?: string;
  selected_option?: { value?: string };
}

interface SlackPayload {
  type?: string;
  team?: { id?: string };
  user?: { id?: string; username?: string; name?: string };
  channel?: { id?: string };
  container?: { channel_id?: string; message_ts?: string };
  message?: { blocks?: Record<string, unknown>[] };
  response_url?: string;
  api_app_id?: string;
  is_enterprise_install?: boolean;
  actions?: SlackAction[];
}

export async function POST(req: Request) {
  if (!slackConfigured()) {
    return NextResponse.json({ error: "Slack not configured" }, { status: 500 });
  }

  const raw = await req.text();
  const ok = verifySlackSignature({
    signature: req.headers.get("x-slack-signature"),
    timestamp: req.headers.get("x-slack-request-timestamp"),
    rawBody: raw,
  });
  if (!ok) {
    console.warn("[slack] signature verify failed");
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let payload: SlackPayload;
  try {
    payload = JSON.parse(new URLSearchParams(raw).get("payload") ?? "") as SlackPayload;
  } catch {
    return NextResponse.json({ error: "Bad payload" }, { status: 400 });
  }

  // Only interactive component presses for now. Slack sends other envelope
  // types (view_submission, shortcuts) that we haven't opted into; 200 them so
  // Slack doesn't badge the message with a failure.
  if (payload.type !== "block_actions") {
    return new NextResponse(null, { status: 200 });
  }

  // A URL button still POSTs here. Answer it with a bare 200 or Slack marks the
  // message with a warning icon — the cards look broken without this.
  const action = payload.actions?.[0];
  if (!action?.action_id || action.action_id === ACTIONS.openApp) {
    return new NextResponse(null, { status: 200 });
  }

  // Org-wide installs make team.id ambiguous, which breaks tenant resolution.
  if (payload.is_enterprise_install) {
    return ephemeral("medianOS doesn't support org-wide Slack installs yet.");
  }

  const teamId = payload.team?.id;
  if (!teamId) return ephemeral("Couldn't identify this Slack workspace.");

  const conn = await connectionForTeam(teamId);
  if (!conn) {
    return ephemeral("This Slack workspace isn't connected to medianOS.");
  }

  // A card copied or forwarded into another channel shouldn't be actionable.
  const channelId = payload.channel?.id ?? payload.container?.channel_id;
  if (channelId && channelId !== conn.channel_id) {
    return ephemeral("Buttons only work in the channel medianOS is configured to post to.");
  }

  const dispatch = await handleAction({
    owner: conn.owner_id,
    action,
    payload,
  });
  return dispatch;
}

/* ---------- dispatch ---------- */

async function handleAction(ctx: {
  owner: string;
  action: SlackAction;
  payload: SlackPayload;
}): Promise<NextResponse> {
  const { owner, action, payload } = ctx;
  const blocks = payload.message?.blocks ?? [];
  const who = payload.user?.username || payload.user?.name || "someone";
  const value = action.value ?? "";

  switch (action.action_id) {
    /* --- fast verbs: one UPDATE each, well inside the 3s budget, so they
       answer with the finished card directly and skip after() entirely. --- */

    case ACTIONS.pauseLead:
    case ACTIONS.resumeLead: {
      if (!value) return ephemeral("That card is missing its lead.");
      const pausing = action.action_id === ACTIONS.pauseLead;
      const res = await runAsOwner(owner, "slack", () =>
        pausing ? pauseLead(value, owner) : engageLead(value, owner),
      );
      if (!res.ok) return ephemeral(res.error ?? "Couldn't change the AI for that lead.");
      await auditClick(owner, "lead", value, `AI ${pausing ? "paused" : "resumed"}`, who);
      return replace(
        settledCard(blocks, `${pausing ? "⏸ AI paused" : "▶️ AI resumed"} by @${who}`, [
          rebuiltAiActions(value, !pausing),
        ]),
      );
    }

    case ACTIONS.setAutonomy: {
      const mode = action.selected_option?.value;
      if (!isAutonomy(mode)) return ephemeral("Unknown autonomy mode.");
      await runAsOwner(owner, "slack", () => setLeadAutonomyForOwner(owner, mode));
      await auditClick(owner, "lead", "settings", `AI autonomy set to ${mode}`, who);
      // Re-render from the value we just wrote, so the control can't sit there
      // claiming a mode that isn't in effect.
      return replace(autonomyCard(mode, `Set by @${who}`));
    }

    /* --- slow verbs: approving runs the whole booking chain (Stripe link,
       lease, intake, email), which is far past Slack's 3s budget. Acknowledge
       instantly with the buttons removed, then finish in after(). --- */

    case ACTIONS.approveRequest:
    case ACTIONS.declineRequest: {
      if (!value) return ephemeral("That card is missing its request.");
      const approving = action.action_id === ACTIONS.approveRequest;
      const container = {
        channel: payload.container?.channel_id ?? payload.channel?.id ?? "",
        ts: payload.container?.message_ts ?? "",
      };

      after(async () => {
        try {
          await runAsOwner(owner, "slack", async () => {
            const card = approving
              ? await finishApprove(owner, value, blocks, who)
              : await finishDecline(owner, value, blocks, who);
            if (container.channel && container.ts) {
              await updateCard(owner, container, card);
            }
          });
        } catch (e) {
          console.error("[slack] action failed:", e instanceof Error ? e.message : e);
          if (container.channel && container.ts) {
            await updateCard(
              owner,
              container,
              settledCard(blocks, `⚠️ Something went wrong. Open the app to finish this.`),
            );
          }
        }
      });

      // Returned within ~100ms. Removing the buttons here is most of the
      // double-click protection; the status guards in the actions are the rest.
      return replace(
        pendingCard(blocks, `⏳ ${approving ? "Approving" : "Declining"}… · @${who}`),
      );
    }
  }

  return ephemeral("That button isn't wired up yet.");
}

/* ---------- the slow verbs ---------- */

async function finishApprove(
  owner: string,
  requestId: string,
  blocks: Record<string, unknown>[],
  who: string,
): Promise<Card> {
  const res = await approveBookingRequest(requestId, owner);

  if (res.ok) {
    await auditClick(owner, "reservation", res.reservationId, "Approved from Slack", who);
    const url = reservationUrl(res.reservationId);
    if (res.automationErrors?.length) {
      // Say so. The in-app card refuses to navigate away when a follow-up
      // failed; the Slack card shouldn't be less honest than that.
      return openOnlyCard(
        blocks,
        `✅ Approved by @${who} — but ${res.automationErrors.length} step${
          res.automationErrors.length === 1 ? "" : "s"
        } didn't finish:\n• ${res.automationErrors.join("\n• ")}`,
        url,
        "Open reservation",
      );
    }
    return openOnlyCard(
      blocks,
      `✅ Approved by @${who} — reservation created, lease + payment link + details form sent`,
      url,
      "Open reservation",
    );
  }

  // Dates got taken between the card being posted and the button being pressed.
  // Restore the buttons: declining may now be what they want.
  if (res.conflict) {
    return {
      blocks: [
        ...blocks,
        {
          type: "context",
          elements: [
            {
              type: "mrkdwn",
              text: `⚠️ Those dates now conflict with an existing booking (next free ${res.conflict.next_free}). Nothing was changed.`,
            },
          ],
        },
      ],
      text: "Those dates now conflict with an existing booking.",
    };
  }

  // Already decided elsewhere — render the terminal state rather than an error.
  // A stale card should become truthful, not shout.
  return openOnlyCard(blocks, `✅ ${res.error ?? "Already decided."}`, requestsUrl(), "Open requests");
}

async function finishDecline(
  owner: string,
  requestId: string,
  blocks: Record<string, unknown>[],
  who: string,
): Promise<Card> {
  const res = await declineBookingRequest(requestId, undefined, owner);
  if (res.ok) {
    await auditClick(owner, "lead", requestId, "Declined from Slack", who);
    return settledCard(blocks, `🚫 Declined by @${who}`);
  }
  return openOnlyCard(blocks, `${res.error ?? "Couldn't decline."}`, requestsUrl(), "Open requests");
}

/* ---------- helpers ---------- */

// Approving a booking is legally meaningful and anyone in the channel can do
// it, so record which Slack user did. That's what record_events.actor is for.
async function auditClick(
  owner: string,
  recordType: "lead" | "reservation",
  recordId: string,
  detail: string,
  who: string,
): Promise<void> {
  if (recordId === "settings") return; // no record to hang it on
  await logEvent({
    ownerId: owner,
    recordType,
    recordId,
    verb: "updated",
    detail,
    actor: `Slack · @${who}`,
  });
}

function rebuiltAiActions(leadId: string, nowPaused: boolean): Record<string, unknown> {
  return {
    type: "actions",
    elements: [
      {
        type: "button",
        text: { type: "plain_text", text: nowPaused ? "Resume AI" : "Pause AI", emoji: true },
        action_id: nowPaused ? ACTIONS.resumeLead : ACTIONS.pauseLead,
        value: leadId,
      },
      {
        type: "button",
        text: { type: "plain_text", text: "Open lead", emoji: true },
        action_id: ACTIONS.openApp,
        url: leadUrl(leadId),
      },
    ],
  };
}

function isAutonomy(v: unknown): v is LeadAutonomy {
  return v === "auto" || v === "review" || v === "manual";
}

// Rewrites the message the button was on, in place.
function replace(card: Card): NextResponse {
  return NextResponse.json({
    replace_original: true,
    text: card.text,
    blocks: card.blocks,
  });
}

// Replaces nothing; shows a private note to the clicker only.
function ephemeral(text: string): NextResponse {
  return NextResponse.json({
    response_type: "ephemeral",
    replace_original: false,
    text,
  });
}
