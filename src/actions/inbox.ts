"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import type {
  Lead,
  LeadMessage,
  Message,
  MessageDirection,
  MessageThread,
} from "@/lib/types";

/* ---------- inbox = the triage lens over leads (the conversation spine) ----------
   The inbox is a "reply now" queue: every conversation is a lead, sorted unread-
   first then by recency, regardless of stage or channel. Opening one clears its
   unread flag. Messaging itself is owned by the conversation (see conversation.ts /
   the shared <Conversation> component), not by this list. */

// Conversations for the inbox list: unread first, then most-recent activity.
// Fail-soft → [] so the inbox still renders before the migration is applied.
export async function listInboxConversations(): Promise<Lead[]> {
  try {
    const owner = await currentOwner();
    const { data, error } = await supabase
      .from("leads")
      .select("*")
      .eq("owner_id", owner)
      .eq("archived", false)
      .order("unread", { ascending: false })
      .order("last_activity_at", { ascending: false });
    if (error) {
      console.warn("listInboxConversations skipped:", error.message);
      return [];
    }
    return (data ?? []) as Lead[];
  } catch (err) {
    console.warn("listInboxConversations failed:", err);
    return [];
  }
}

// A single conversation (lead + its full message history) for the reading pane.
export async function getLeadWithMessages(
  id: string,
): Promise<{ lead: Lead; messages: LeadMessage[] } | null> {
  try {
    const owner = await currentOwner();
    const { data: lead, error } = await supabase
      .from("leads")
      .select("*")
      .eq("owner_id", owner)
      .eq("id", id)
      .maybeSingle();
    if (error || !lead) return null;
    const { data: messages } = await supabase
      .from("lead_messages")
      .select("*")
      .eq("owner_id", owner)
      .eq("lead_id", id)
      .order("created_at", { ascending: true });
    return {
      lead: lead as Lead,
      messages: (messages ?? []) as LeadMessage[],
    };
  } catch (err) {
    console.warn("getLeadWithMessages failed:", err);
    return null;
  }
}

// Clear the unread flag when a conversation is opened. Fail-soft before migration.
export async function markLeadRead(id: string): Promise<void> {
  try {
    const owner = await currentOwner();
    const { error } = await supabase
      .from("leads")
      .update({ unread: false })
      .eq("owner_id", owner)
      .eq("id", id)
      .eq("unread", true); // no-op write when already read
    if (error) return;
    revalidatePath("/", "layout");
  } catch {
    /* column not migrated yet — ignore */
  }
}

// Unread conversation count for the sidebar badge. Fail-soft → 0.
export async function unreadConversationCount(): Promise<number> {
  try {
    const owner = await currentOwner();
    const { count, error } = await supabase
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", owner)
      .eq("unread", true)
      .eq("archived", false);
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

// Find an existing inbox thread for a guest's email — used to link a lead's
// Furnished Finder conversation to its manual inbox thread when the same guest
// reaches out on another channel. Newest match wins; null if none / pre-migration.
export async function findThreadIdForEmail(
  email: string | null,
): Promise<string | null> {
  if (!email?.trim()) return null;
  try {
    const owner = await currentOwner();
    const { data } = await supabase
      .from("message_threads")
      .select("id")
      .eq("owner_id", owner)
      .ilike("guest_email", email.trim())
      .order("last_message_at", { ascending: false })
      .limit(1);
    return (data?.[0]?.id as string) ?? null;
  } catch {
    return null;
  }
}

// Threads, most-recent activity first. Fail-soft: returns [] before the
// migration is applied so the inbox still renders.
export async function listThreads(): Promise<MessageThread[]> {
  try {
    const owner = await currentOwner();
    const { data, error } = await supabase
      .from("message_threads")
      .select("*")
      .eq("owner_id", owner)
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false });
    if (error) {
      console.warn("listThreads skipped:", error.message);
      return [];
    }
    return (data ?? []) as MessageThread[];
  } catch (err) {
    console.warn("listThreads failed:", err);
    return [];
  }
}

export async function getThreadWithMessages(
  id: string,
): Promise<{ thread: MessageThread; messages: Message[] } | null> {
  try {
    const owner = await currentOwner();
    const { data: thread, error } = await supabase
      .from("message_threads")
      .select("*")
      .eq("owner_id", owner)
      .eq("id", id)
      .maybeSingle();
    if (error || !thread) return null;
    const { data: messages } = await supabase
      .from("messages")
      .select("*")
      .eq("owner_id", owner)
      .eq("thread_id", id)
      .order("sent_at", { ascending: true });
    return {
      thread: thread as MessageThread,
      messages: (messages ?? []) as Message[],
    };
  } catch (err) {
    console.warn("getThreadWithMessages failed:", err);
    return null;
  }
}

export async function createThread(): Promise<MessageThread> {
  const owner = await currentOwner();
  const reply_token = crypto.randomUUID().replace(/-/g, "");
  const { data, error } = await supabase
    .from("message_threads")
    .insert({ owner_id: owner, channel: "Other", reply_token })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  revalidatePath("/inbox");
  return data as MessageThread;
}

export async function updateThread(
  id: string,
  patch: Partial<
    Pick<
      MessageThread,
      | "guest_name"
      | "guest_email"
      | "subject"
      | "property_id"
      | "reservation_id"
      | "channel"
      | "archived"
    >
  >,
): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("message_threads")
    .update(patch)
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/inbox");
}

export async function deleteThread(id: string): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("message_threads")
    .delete()
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/inbox");
}

// Route an inbound reply (matched by its thread reply_token) into the thread as
// a 'received' message. Returns false if no thread matches the token. Runs from
// the inbound webhook with NO session — the globally-unique token is the auth,
// and addMessage stamps the message with the thread's own owner_id.
export async function appendInboundReply(
  replyToken: string,
  body: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("message_threads")
    .select("id")
    .eq("reply_token", replyToken)
    .maybeSingle();
  if (!data) return false;
  await addMessage(data.id as string, "received", body);
  return true;
}

// Shared by the authed send path AND the session-less inbound webhook, so it
// resolves the tenant from the thread rather than from currentOwner().
export async function addMessage(
  threadId: string,
  direction: MessageDirection,
  body: string,
): Promise<Message> {
  const { data: thread } = await supabase
    .from("message_threads")
    .select("owner_id")
    .eq("id", threadId)
    .maybeSingle();
  const ownerId = (thread?.owner_id as string | undefined) ?? null;
  const { data, error } = await supabase
    .from("messages")
    .insert({ owner_id: ownerId, thread_id: threadId, direction, body })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  // Bump the thread to the top, and flag unread on a guest reply. A user-sent
  // message (or note) means they're looking at it, so it clears unread.
  await supabase
    .from("message_threads")
    .update({
      last_message_at: (data as Message).sent_at,
      unread: direction === "received",
    })
    .eq("id", threadId);
  revalidatePath("/inbox");
  revalidatePath("/", "layout"); // refresh the sidebar unread badge
  return data as Message;
}

// Clear the unread flag when a thread is opened. Fail-soft before the migration.
export async function markThreadRead(id: string): Promise<void> {
  try {
    const owner = await currentOwner();
    const { error } = await supabase
      .from("message_threads")
      .update({ unread: false })
      .eq("owner_id", owner)
      .eq("id", id)
      .eq("unread", true); // no-op write when already read
    if (error) return;
    revalidatePath("/", "layout");
  } catch {
    /* column not migrated yet — ignore */
  }
}

// Unread thread count for the sidebar badge. Fail-soft → 0.
export async function unreadThreadCount(): Promise<number> {
  try {
    const owner = await currentOwner();
    const { count, error } = await supabase
      .from("message_threads")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", owner)
      .eq("unread", true)
      .eq("archived", false);
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

// Background refresh for the sidebar badge: return the unread-conversation count.
// Inbound replies (Tier 0 and Gmail-sent Tier 1) arrive via the Resend webhook,
// which marks the lead unread — so this is just a count.
export async function refreshInbox(): Promise<number> {
  return unreadConversationCount();
}
