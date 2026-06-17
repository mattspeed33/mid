"use server";

import { revalidatePath } from "next/cache";
import { currentOwner } from "@/lib/owner";
import {
  steelConfigured,
  createLoginSession,
  captureContext,
  releaseSession,
} from "@/lib/steel";
import { getFfConnection, upsertFfConnection } from "@/lib/ff-connection";
import type { FfConnectionStatus } from "@/lib/types";

export interface FfStatus {
  configured: boolean; // Steel env present
  status: FfConnectionStatus;
  label: string | null;
  lastSyncedAt: string | null;
}

export async function getFfStatus(): Promise<FfStatus> {
  const configured = steelConfigured();
  try {
    const owner = await currentOwner();
    const c = await getFfConnection(owner);
    return {
      configured,
      status: c?.status ?? "disconnected",
      label: c?.ff_user_label ?? null,
      lastSyncedAt: c?.last_synced_at ?? null,
    };
  } catch {
    return { configured, status: "disconnected", label: null, lastSyncedAt: null };
  }
}

// Open a live browser on the owner's persistent context and return its embeddable
// URL — the landlord logs into Furnished Finder (incl. 2FA) inside it. Reuses an
// existing context so a reconnect doesn't always require a fresh login.
export async function startFfConnect(): Promise<{
  ok: boolean;
  liveViewUrl?: string;
  error?: string;
}> {
  if (!steelConfigured())
    return { ok: false, error: "Browser service not configured." };
  try {
    const owner = await currentOwner();
    const existing = await getFfConnection(owner);
    // Replay any prior auth so a reconnect may skip the login entirely.
    const { sessionId, liveViewUrl } = await createLoginSession(
      existing?.auth_context ?? undefined,
    );
    await upsertFfConnection(owner, {
      provider: "steel",
      live_session_id: sessionId,
    });
    return { ok: true, liveViewUrl };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// The landlord clicked "I've logged in": capture the post-login auth state (so the
// worker can reuse it) BEFORE releasing the session, then mark connected. The worker
// verifies on its first post and flips to 'expired' if the login didn't take.
export async function finishFfConnect(): Promise<{ ok: boolean; error?: string }> {
  try {
    const owner = await currentOwner();
    const c = await getFfConnection(owner);
    if (!c?.live_session_id)
      return { ok: false, error: "Start the connection first." };
    let auth_context: unknown = null;
    try {
      auth_context = await captureContext(c.live_session_id);
    } catch (e) {
      console.warn("captureContext failed:", e instanceof Error ? e.message : e);
    }
    await releaseSession(c.live_session_id);
    await upsertFfConnection(owner, {
      status: "connected",
      live_session_id: null,
      last_error: null,
      ...(auth_context ? { auth_context } : {}),
    });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function disconnectFf(): Promise<void> {
  const owner = await currentOwner();
  const c = await getFfConnection(owner);
  if (c?.live_session_id) await releaseSession(c.live_session_id);
  await upsertFfConnection(owner, {
    status: "disconnected",
    live_session_id: null,
  });
  revalidatePath("/settings");
}
