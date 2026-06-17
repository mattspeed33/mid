import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/owner";
import {
  isGmailConnected,
  listMessages,
  getMessage,
  sendGmail,
} from "@/lib/gmail";

export const dynamic = "force-dynamic";

// TEMPORARY Phase-0 validation for the email-only FF pivot. Session-authed.
//
//   GET /api/dev/ff-test-reply
//     → DRY RUN: lists recent Furnished Finder emails in your Gmail with the
//       headers we'd need to reply in-thread (reply-to, Message-ID, threadId).
//       Sends nothing.
//
//   GET /api/dev/ff-test-reply?send=<gmailMessageId>
//     → Sends ONE threaded reply to that message's FF thread, from your Gmail.
//       Pick an id from the dry-run list that is safe to post into (e.g. an old
//       or test conversation) — this posts a real message into that FF thread.
//
// Delete this route once the email-reply path is validated.
export async function GET(req: Request) {
  let owner: string;
  try {
    owner = await currentOwner();
  } catch {
    return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  }

  if (!(await isGmailConnected(owner))) {
    return NextResponse.json({
      ok: false,
      error: "Connect Gmail first (and grant the new read permission).",
    });
  }

  const recent = await listMessages(
    owner,
    "from:furnishedfinder.com newer_than:14d",
    10,
  );
  if (!recent.length) {
    return NextResponse.json({
      ok: false,
      error:
        "No emails from furnishedfinder.com in the last 14 days. (If your FF mail comes from a different sender, tell me what it is.)",
    });
  }

  const sendId = new URL(req.url).searchParams.get("send");

  // DRY RUN — report what we can read, send nothing.
  if (!sendId) {
    const details = await Promise.all(
      recent.map(async (m) => {
        const full = await getMessage(owner, m.id);
        return {
          gmailMessageId: m.id,
          threadId: m.threadId,
          subject: full?.subject ?? null,
          from: full?.from ?? null,
          replyTo: full?.replyTo ?? null,
          ffMessageId: full?.messageId ?? null,
          canThread: !!(full?.messageId && (full?.replyTo || full?.from)),
        };
      }),
    );
    return NextResponse.json({
      ok: true,
      mode: "dry-run",
      found: details.length,
      messages: details,
      next:
        "Pick a SAFE one and call again with ?send=<gmailMessageId> to post a real threaded test reply, then check the FF conversation.",
    });
  }

  // SEND — post one threaded reply into the chosen FF thread.
  const msg = await getMessage(owner, sendId);
  if (!msg) {
    return NextResponse.json({ ok: false, error: "Couldn't read that message." });
  }
  const to = msg.replyTo || msg.from;
  if (!to) {
    return NextResponse.json({
      ok: false,
      error: "That FF email has no Reply-To/From to reply to.",
    });
  }
  const subject = msg.subject?.toLowerCase().startsWith("re:")
    ? msg.subject
    : `Re: ${msg.subject ?? "your message"}`;
  const references = [msg.references, msg.messageId].filter(Boolean).join(" ");

  const res = await sendGmail(owner, {
    to,
    subject,
    fromName: "Modernova",
    html: "<p>Hi! Just confirming I received your message — I'll follow up shortly. Thanks!</p>",
    inReplyTo: msg.messageId ?? undefined,
    references: references || undefined,
    gmailThreadId: msg.threadId,
  });

  return NextResponse.json({
    ok: !res.error,
    mode: "send",
    sentTo: to,
    ffSubject: msg.subject,
    ffMessageId: msg.messageId,
    gmailThreadId: msg.threadId,
    sendResult: res,
    next: "Now open that conversation on Furnished Finder — did the reply appear in the thread?",
  });
}
