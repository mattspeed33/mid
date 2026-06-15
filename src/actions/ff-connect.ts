"use server";

import { revalidatePath } from "next/cache";
import { currentOwner } from "@/lib/owner";
import {
  browserbaseConfigured,
  createContext,
  createLiveSession,
  endSession,
} from "@/lib/browserbase";
import { getFfConnection, upsertFfConnection } from "@/lib/ff-connection";
import type { FfConnectionStatus } from "@/lib/types";

export interface FfStatus {
  configured: boolean; // Browserbase env present
  status: FfConnectionStatus;
  label: string | null;
  lastSyncedAt: string | null;
}

export async function getFfStatus(): Promise<FfStatus> {
  const configured = browserbaseConfigured();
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
  if (!browserbaseConfigured())
    return { ok: false, error: "Browser service not configured." };
  try {
    const owner = await currentOwner();
    const existing = await getFfConnection(owner);
    const contextId = existing?.context_id || (await createContext());
    const { sessionId, liveViewUrl } = await createLiveSession(contextId);
    await upsertFfConnection(owner, {
      provider: "browserbase",
      context_id: contextId,
      live_session_id: sessionId,
    });
    return { ok: true, liveViewUrl };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// The landlord clicked "I've logged in": release the live session (the context
// keeps the auth) and mark connected. The worker verifies on its first pass and
// flips to 'expired' if the login didn't actually take.
export async function finishFfConnect(): Promise<{ ok: boolean; error?: string }> {
  try {
    const owner = await currentOwner();
    const c = await getFfConnection(owner);
    if (!c?.context_id) return { ok: false, error: "Start the connection first." };
    if (c.live_session_id) await endSession(c.live_session_id);
    await upsertFfConnection(owner, {
      status: "connected",
      live_session_id: null,
      last_error: null,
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
  if (c?.live_session_id) await endSession(c.live_session_id);
  await upsertFfConnection(owner, {
    status: "disconnected",
    live_session_id: null,
  });
  revalidatePath("/settings");
}
