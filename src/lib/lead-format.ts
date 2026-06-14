import { formatDate } from "@/lib/format";
import type { BadgeTone } from "@/components/status";
import type { Lead, LeadDraftStatus, LeadTier } from "@/lib/types";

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
