"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import type {
  Message,
  MessageDirection,
  MessageThread,
} from "@/lib/types";

// Threads, most-recent activity first. Fail-soft: returns [] before the
// migration is applied so the inbox still renders.
export async function listThreads(): Promise<MessageThread[]> {
  try {
    const { data, error } = await supabase
      .from("message_threads")
      .select("*")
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
    const { data: thread, error } = await supabase
      .from("message_threads")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error || !thread) return null;
    const { data: messages } = await supabase
      .from("messages")
      .select("*")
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
  const reply_token = crypto.randomUUID().replace(/-/g, "");
  const { data, error } = await supabase
    .from("message_threads")
    .insert({ channel: "Other", reply_token })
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
  const { error } = await supabase
    .from("message_threads")
    .update(patch)
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/inbox");
}

export async function deleteThread(id: string): Promise<void> {
  const { error } = await supabase
    .from("message_threads")
    .delete()
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/inbox");
}

// Route an inbound reply (matched by its thread reply_token) into the thread as
// a 'received' message. Returns false if no thread matches the token.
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

export async function addMessage(
  threadId: string,
  direction: MessageDirection,
  body: string,
): Promise<Message> {
  const { data, error } = await supabase
    .from("messages")
    .insert({ thread_id: threadId, direction, body })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  // Bump the thread so it sorts to the top of the list.
  await supabase
    .from("message_threads")
    .update({ last_message_at: (data as Message).sent_at })
    .eq("id", threadId);
  revalidatePath("/inbox");
  return data as Message;
}
