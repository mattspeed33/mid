import { formatDate } from "@/lib/format";
import type { BadgeTone } from "@/components/status";
import { isWonStage } from "@/lib/types";
import type {
  Lead,
  LeadAutonomy,
  LeadDraftStatus,
  LeadTier,
  ReplyChannel,
} from "@/lib/types";

// The delivery targets this conversation actually has, richest first. Order is
// load-bearing: the head of the list is the default, and Furnished Finder leads
// it so a lead that arrived on the platform keeps replying there unless the
// operator says otherwise. Pure, so the composer and the send path agree on what
// exists without a round trip.
export function replyChannels(
  lead: Pick<Lead, "ff_reply_to" | "guest_email"> | null,
): { id: ReplyChannel; label: string; to: string }[] {
  if (!lead) return [];
  const out: { id: ReplyChannel; label: string; to: string }[] = [];
  if (lead.ff_reply_to)
    out.push({ id: "furnished_finder", label: "Furnished Finder", to: lead.ff_reply_to });
  if (lead.guest_email)
    out.push({ id: "email", label: "Email", to: lead.guest_email });
  return out;
}

// Days of silence before an unanswered intro reads as cold. Mirrors the
// auto-archive window so "No response" lines up with what gets swept.
const COLD_DAYS = 14;

// Where the *guest* stands with our introduction — the real signal of what's
// happening, distinct from leadAiStatus (what our AI last did). Surfaced next to
// the AI status on the board and list.
export function leadEngagement(
  lead: Pick<
    Lead,
    "stage" | "last_inbound_at" | "portal_opened_at" | "sent_at" | "unread" | "last_activity_at"
  >,
): { label: string; tone: BadgeTone } {
  if (isWonStage(lead.stage)) return { label: "Booked", tone: "success" };
  if (lead.stage === "lost") return { label: "Lost", tone: "neutral" };
  if (lead.last_inbound_at) {
    return lead.unread
      ? { label: "Replied · new", tone: "warm" }
      : { label: "Replied", tone: "success" };
  }
  if (lead.portal_opened_at) return { label: "Opened portal", tone: "info" };
  if (lead.sent_at) {
    const silentMs = Date.now() - new Date(lead.last_activity_at).getTime();
    if (silentMs > COLD_DAYS * 86_400_000)
      return { label: "No response", tone: "neutral" };
    return { label: "Awaiting reply", tone: "info" };
  }
  return { label: "Not contacted", tone: "neutral" };
}

// At-a-glance conversation status: what the AI last did, or that it needs the
// operator. Shared by the pipeline card and the list view.
export function leadAiStatus(
  lead: Pick<Lead, "needs_attention" | "last_ai_action" | "auto_engage">,
): { label: string; tone: BadgeTone } {
  if (lead.needs_attention) return { label: "⚠ Needs you", tone: "warm" };
  if (!lead.auto_engage) return { label: "AI idle", tone: "neutral" };
  switch (lead.last_ai_action) {
    case "shared_portal":
      return { label: "Shared portal", tone: "info" };
    case "proposed_booking":
      return { label: "Proposed booking", tone: "success" };
    case "shared_contact":
      return { label: "Shared contact", tone: "info" };
    case "sent":
      return { label: "AI replied", tone: "success" };
    default:
      return { label: "New", tone: "neutral" };
  }
}

// Who's driving this conversation — the supervision signal, glanceable on every
// surface. Distinct from leadAiStatus (what the AI last *did*): this answers the
// one question the operator cares about — is the AI handling it, does it need me,
// or am I on my own? "You're driving" = auto-engage is off for this lead.
export function leadAutonomy(
  lead: Pick<Lead, "needs_attention" | "auto_engage">,
  globalAutonomy?: LeadAutonomy,
): { label: string; tone: BadgeTone } {
  if (lead.needs_attention) return { label: "Needs you", tone: "warm" };
  // Paused on this lead, or the AI is globally Off → the operator is driving.
  if (!lead.auto_engage || globalAutonomy === "manual")
    return { label: "You're driving", tone: "neutral" };
  return { label: "AI driving", tone: "success" };
}

// Tier → badge tone: A reads green (strong), B warm, C neutral.
export function tierTone(tier: LeadTier | null): BadgeTone {
  if (tier === "A") return "income";
  if (tier === "B") return "warm";
  return "neutral";
}

export function draftStatusLabel(status: LeadDraftStatus): string {
  switch (status) {
    case "drafted":
      return "Draft ready";
    case "approved":
      return "Approved";
    case "sent":
      return "Replied";
    default:
      return "No draft";
  }
}

export function draftStatusTone(status: LeadDraftStatus): BadgeTone {
  switch (status) {
    case "drafted":
      return "info";
    case "sent":
      return "success";
    default:
      return "neutral";
  }
}

// "Jun 1 → Sep 1" / "Jun 1 →" / "" — the desired stay window.
export function desiredRange(
  checkIn: string | null,
  checkOut: string | null,
): string {
  if (!checkIn && !checkOut) return "";
  const a = checkIn ? formatDate(checkIn) : "?";
  const b = checkOut ? formatDate(checkOut) : "?";
  return `${a} → ${b}`;
}
