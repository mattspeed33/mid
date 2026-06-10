"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addFeed, deleteFeed } from "@/actions/feeds";
import { PLATFORMS, type IcalFeed, type Platform } from "@/lib/types";
import { formatDate } from "@/lib/format";
import { SyncButton } from "./sync-button";

// Manage a property's iCal export URLs (one per platform) + per-property sync.
export function FeedManager({
  propertyId,
  feeds,
}: {
  propertyId: string;
  feeds: IcalFeed[];
}) {
  const router = useRouter();
  const [platform, setPlatform] = useState<Platform>("Airbnb");
  const [url, setUrl] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function add() {
    if (!url.trim()) return;
    setError(null);
    startTransition(async () => {
      try {
        await addFeed(propertyId, platform, url.trim());
        setUrl("");
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not add feed.");
      }
    });
  }

  return (
    <div>
      {feeds.length > 0 && (
        <ul className="mb-3 divide-y divide-line rounded-lg border border-line">
          {feeds.map((f) => (
            <li key={f.id} className="flex items-center gap-3 px-3 py-2 text-[13px]">
              <span className="w-32 shrink-0 text-ink">{f.platform}</span>
              <span className="flex-1 truncate text-faint" title={f.url}>
                {f.url}
              </span>
              <span className="shrink-0 text-[12px] text-faint">
                {f.last_synced_at
                  ? `synced ${formatDate(f.last_synced_at.slice(0, 10))}`
                  : "never synced"}
              </span>
              <button
                onClick={() =>
                  startTransition(async () => {
                    await deleteFeed(f.id, propertyId);
                    router.refresh();
                  })
                }
                className="shrink-0 text-[12px] text-muted transition-colors hover:text-expense"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center gap-2">
        <select
          value={platform}
          onChange={(e) => setPlatform(e.target.value as Platform)}
          className="rounded-md border border-line bg-app px-2 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
        >
          {PLATFORMS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://… iCal export URL"
          className="flex-1 rounded-md border border-line bg-app px-2 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
        />
        <button
          onClick={add}
          disabled={pending || !url.trim()}
          className="rounded-md border border-line px-3 py-1.5 text-[13px] text-ink transition-colors hover:bg-hover disabled:opacity-50"
        >
          Add feed
        </button>
      </div>

      {error && <p className="mt-2 text-[12px] text-expense">{error}</p>}

      <div className="mt-3">
        <SyncButton propertyId={propertyId} />
      </div>
    </div>
  );
}
