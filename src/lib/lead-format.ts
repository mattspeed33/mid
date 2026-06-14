import { formatDate } from "@/lib/format";
import type { BadgeTone } from "@/components/status";
import type { LeadDraftStatus, LeadTier } from "@/lib/types";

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
