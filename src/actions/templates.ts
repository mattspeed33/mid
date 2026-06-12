"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";
import type { EmailTemplate } from "@/lib/types";

// Email templates. Reads are fail-soft (return [] before the migration applies).
export async function listTemplates(): Promise<EmailTemplate[]> {
  try {
    const owner = await currentOwner();
    const { data, error } = await supabase
      .from("email_templates")
      .select("*")
      .eq("owner_id", owner)
      .order("kind", { ascending: true })
      .order("name", { ascending: true });
    if (error) {
      console.warn("listTemplates skipped:", error.message);
      return [];
    }
    return (data ?? []) as EmailTemplate[];
  } catch (err) {
    console.warn("listTemplates failed:", err);
    return [];
  }
}

export async function createTemplate(): Promise<EmailTemplate> {
  const owner = await currentOwner();
  const { data, error } = await supabase
    .from("email_templates")
    .insert({ owner_id: owner, name: "Untitled template", kind: "custom" })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  revalidatePath("/automations");
  return data as EmailTemplate;
}

export async function updateTemplate(
  id: string,
  patch: Partial<Pick<EmailTemplate, "name" | "subject" | "body" | "kind" | "enabled">>,
): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("email_templates")
    .update(patch)
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/automations");
}

export async function deleteTemplate(id: string): Promise<void> {
  const owner = await currentOwner();
  const { error } = await supabase
    .from("email_templates")
    .delete()
    .eq("owner_id", owner)
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/automations");
}
