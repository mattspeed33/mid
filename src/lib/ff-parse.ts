import "server-only";
import { htmlToText } from "@/lib/email-text";
import type { LeadIngestPayload } from "@/lib/types";

// Tolerant parser for Furnished Finder notification emails. FF has no API and its
// email format drifts, so this extracts what it confidently can and flags the rest
// for review rather than dropping the lead. Regex fallback for when the AI parser
// (extractFfEmailAI) is unavailable.

// Distinct Furnished Finder links from an email's HTML — the "Reply to This Message"
// thread URL is one of them. Shared by the AI extractor and this regex fallback so
// the thread link survives even when the AI is down.
export function ffLinks(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of raw.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    const href = m[1];
    if (/furnishedfinder\.com/i.test(href) && !seen.has(href)) {
      seen.add(href);
      out.push(href);
    }
  }
  return out;
}

// FF's current email format carries the stable per-conversation key in the reply-to
// address — "conversation-<id>@…furnishedfinder.com" — which is identical for every
// message in a thread (unlike the Gmail threadId, which changes per email). This is
// the most reliable anchor for threading replies onto the right lead. Accepts a bare
// address or a "Name <addr>" header. Returns the normalized address, or null.
export function ffConversationKey(addr: string | null | undefined): string | null {
  if (!addr) return null;
  const m = addr
    .toLowerCase()
    .match(/conversation-[a-z0-9]+@[a-z0-9.-]*furnishedfinder\.com/i);
  return m ? m[0] : null;
}

// The FF message-thread URL (the "Reply to This Message" button's href): prefer a
// messaging/thread/reply link, else the first FF link found, else null.
export function ffThreadUrl(raw: string): string | null {
  const links = ffLinks(raw);
  return (
    links.find((l) => /message|thread|reply|conversation/i.test(l)) ??
    links[0] ??
    null
  );
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

// Normalize common date shapes to ISO (YYYY-MM-DD). Returns null if unrecognized.
function toISO(raw: string): string | null {
  const s = raw.trim();
  // 2026-06-15
  let m = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  // 6/15/2026 or 06/15/26
  m = s.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/);
  if (m) {
    const yr = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${yr}-${pad(+m[1])}-${pad(+m[2])}`;
  }
  // June 15, 2026  /  Jun 15 2026
  m = s.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (m) {
    const mo = MONTHS[m[1].slice(0, 3).toLowerCase()];
    if (mo) return `${m[3]}-${pad(mo)}-${pad(+m[2])}`;
  }
  return null;
}

function firstMatch(text: string, patterns: RegExp[]): string | null {
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) return m[1].trim();
  }
  return null;
}

export interface ParsedFF extends LeadIngestPayload {
  source: "Furnished Finder";
  needsReview: boolean;
  propertyTitle: string | null; // listing name for matchPropertyByName (not a leads column)
}

// Parse a raw FF notification email (plain text or HTML) into a lead payload.
// Always returns a payload; sets needsReview when key fields are missing. The
// subject ("New Message from <name> for <property>") carries the guest name that
// the body often omits, so pass it in when available.
export function parseFurnishedFinderEmail(
  raw: string,
  subject?: string | null,
): ParsedFF {
  // Use htmlToText for real markup so block tags become line breaks (better message
  // splitting); fall back to a naive tag strip for already-plain input.
  const stripped = /<[a-z][\s\S]*>/i.test(raw)
    ? htmlToText(raw)
    : raw.replace(/<[^>]+>/g, " ");
  const text =
    (subject ? subject + "\n" : "") +
    stripped.replace(/\r/g, "").replace(/[ \t]+/g, " ");

  const guestName = firstMatch(text, [
    /new (?:message|inquiry|lead) from\s+([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,2})/i,
    /(?:from|name)\s*:\s*([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,2})/i,
  ]);

  // The listing title — from the subject ("…from <name> for <property>"), so we can
  // match it to one of the owner's properties even when the AI is unavailable.
  const propertyTitle = subject
    ? firstMatch(subject, [/\bfor\s+(.+?)\s*$/i])
    : null;

  const guestEmail = firstMatch(text, [
    /\b([A-Za-z0-9._%+-]+@(?!furnishedfinder\.com)[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/,
  ]);

  const phone = firstMatch(text, [
    /\b(\+?1?[\s.-]?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4})\b/,
  ]);

  const checkInRaw = firstMatch(text, [
    /(?:move[\s-]?in|check[\s-]?in|start|arrival|from)\s*(?:date)?\s*[:\-]?\s*([A-Za-z0-9,\/.\s-]{6,18}\d)/i,
  ]);
  const checkOutRaw = firstMatch(text, [
    /(?:move[\s-]?out|check[\s-]?out|end|departure|to|until)\s*(?:date)?\s*[:\-]?\s*([A-Za-z0-9,\/.\s-]{6,18}\d)/i,
  ]);

  // Prefer the FF thread URL (from the raw HTML) as the dedup key — same anchor the
  // AI path uses — falling back to any "message id #" text in the body.
  const threadUrl = ffThreadUrl(raw);
  const externalId =
    threadUrl ??
    firstMatch(text, [
      /(?:message|inquiry|conversation|thread)\s*(?:id|#)\s*[:\-]?\s*([A-Za-z0-9-]{4,})/i,
    ]);

  // Best-effort message body: text after a "message:" / "wrote:" marker, else the
  // longest paragraph (FF wraps the prospect's note in boilerplate).
  let message = firstMatch(text, [
    /(?:message|wrote|note)\s*[:\-]\s*([\s\S]{20,1200}?)(?:\n\s*\n|reply|view (?:message|inquiry)|unsubscribe|$)/i,
  ]);
  if (!message) {
    const paras = text
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => p.length > 40 && !/unsubscribe|furnishedfinder\.com/i.test(p));
    paras.sort((a, b) => b.length - a.length);
    message = paras[0] ?? null;
  }

  const desiredCheckIn = checkInRaw ? toISO(checkInRaw) : null;
  const desiredCheckOut = checkOutRaw ? toISO(checkOutRaw) : null;

  const needsReview = !guestName || !message;

  return {
    source: "Furnished Finder",
    guestName,
    guestEmail,
    phone,
    message,
    desiredCheckIn,
    desiredCheckOut,
    externalId,
    ffThreadUrl: threadUrl,
    rawEmail: raw,
    needsReview,
    propertyTitle,
  };
}
