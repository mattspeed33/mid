"use server";

import { supabase } from "@/lib/supabase";
import { currentOwner } from "@/lib/owner";

// Record search behind the command palette: find a guest, property, or
// reservation by name (not just jump to a screen). Owner-scoped, fail-soft, and
// capped so the palette stays fast.

export interface RecordHit {
  label: string;
  sub: string | null;
  kind: string; // "Lead" | "Property" | "Reservation"
  glyph: string;
  href: string;
}

export async function searchRecords(rawQuery: string): Promise<RecordHit[]> {
  // Strip characters that are significant in PostgREST filter strings so a stray
  // comma/paren can't break the .or() syntax; names are letters anyway.
  const q = rawQuery.replace(/[,()*%\\.]/g, " ").trim();
  if (q.length < 2) return [];
  const like = `%${q}%`;

  try {
    const owner = await currentOwner();
    const [leads, props, resv] = await Promise.all([
      supabase
        .from("leads")
        .select("id, guest_name, guest_email, subject")
        .eq("owner_id", owner)
        .or(`guest_name.ilike.${like},guest_email.ilike.${like},subject.ilike.${like}`)
        .order("last_activity_at", { ascending: false })
        .limit(5),
      supabase
        .from("properties")
        .select("id, name, address")
        .eq("owner_id", owner)
        .or(`name.ilike.${like},address.ilike.${like}`)
        .limit(5),
      supabase
        .from("reservations")
        .select("id, guest_name, check_in")
        .eq("owner_id", owner)
        .ilike("guest_name", like)
        .order("check_in", { ascending: false })
        .limit(5),
    ]);

    const hits: RecordHit[] = [];
    for (const l of leads.data ?? [])
      hits.push({
        label: (l.guest_name as string) || (l.guest_email as string) || "Lead",
        sub: (l.subject as string) || (l.guest_email as string) || null,
        kind: "Lead",
        glyph: "✦",
        href: `/leads/${l.id}`,
      });
    for (const p of props.data ?? [])
      hits.push({
        label: (p.name as string) || "Property",
        sub: (p.address as string) || null,
        kind: "Property",
        glyph: "⌂",
        href: `/properties/${p.id}`,
      });
    for (const r of resv.data ?? [])
      hits.push({
        label: (r.guest_name as string) || "Guest",
        sub: (r.check_in as string) || null,
        kind: "Reservation",
        glyph: "▣",
        href: `/reservations/${r.id}`,
      });
    return hits;
  } catch (e) {
    console.warn("searchRecords failed:", e);
    return [];
  }
}
