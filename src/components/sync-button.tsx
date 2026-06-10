"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { syncFeeds } from "@/actions/reservations";

// "Sync feeds" button. Optional propertyId scopes the sync to one unit.
export function SyncButton({ propertyId }: { propertyId?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  function run() {
    setMsg(null);
    startTransition(async () => {
      try {
        const r = await syncFeeds(propertyId);
        if (r.feeds === 0) {
          setIsError(false);
          setMsg("No iCal feeds configured yet.");
        } else if (r.errors.length) {
          setIsError(true);
          setMsg(r.errors.join("; "));
        } else {
          setIsError(false);
          setMsg(
            `Synced ${r.feeds} feed${r.feeds === 1 ? "" : "s"}: ${r.added} added, ${r.updated} updated.`,
          );
        }
        router.refresh();
      } catch (e) {
        setIsError(true);
        setMsg(e instanceof Error ? e.message : "Sync failed.");
      }
    });
  }

  return (
    <div className="flex items-center gap-3">
      <button
        onClick={run}
        disabled={pending}
        className="rounded-md border border-line px-3 py-1.5 text-[13px] text-ink transition-colors hover:bg-hover disabled:opacity-50"
      >
        {pending ? "Syncing…" : "Sync feeds"}
      </button>
      {msg && (
        <span className={`text-[12px] ${isError ? "text-expense" : "text-muted"}`}>
          {msg}
        </span>
      )}
    </div>
  );
}
