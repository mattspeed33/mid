"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import type { Lead, LeadMessage } from "@/lib/types";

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

// Background refresh for the sidebar badge: return the unread-conversation count.
// Inbound replies (Tier 0 and Gmail-sent Tier 1) arrive via the Resend webhook,
// which marks the lead unread — so this is just a count.
export async function refreshInbox(): Promise<number> {
  return unreadConversationCount();
}
