"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase";
import type { EmailTemplate } from "@/lib/types";

// Email templates. Reads are fail-soft (return [] before the migration applies).
export async function listTemplates(): Promise<EmailTemplate[]> {
  try {
    const { data, error } = await supabase
      .from("email_templates")
      .select("*")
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
  const { data, error } = await supabase
    .from("email_templates")
    .insert({ name: "Untitled template", kind: "custom" })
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
  const { error } = await supabase
    .from("email_templates")
    .update(patch)
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/automations");
}

export async function deleteTemplate(id: string): Promise<void> {
  const { error } = await supabase.from("email_templates").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/automations");
}
