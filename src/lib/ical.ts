import "server-only";
import ical, { type VEvent } from "node-ical";
import { assertSafeFetchUrl } from "@/lib/ssrf";

// Parses an iCal (.ics) feed from Airbnb / Furnished Finder / VRBO into
// normalized date blocks. These feeds carry only dates + an opaque SUMMARY and
// a stable UID — never guest name, rent, or payout. The end date is the
// checkout day (exclusive), which matches our reservation semantics.

export interface IcalEvent {
  uid: string;
  start: string; // ISO date (YYYY-MM-DD)
  end: string; // ISO date (YYYY-MM-DD), exclusive
  summary: string | null;
}

// Format a Date to YYYY-MM-DD using local components. node-ical builds
// VALUE=DATE all-day events at local midnight of the intended day, so local
// getters return the correct calendar date without timezone drift.
function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Fetch the feed body with SSRF protection: the URL is validated before the
// request, redirects are followed manually so each hop is re-validated (a public
// URL can't 302 into an internal host), and non-2xx responses fail closed.
async function fetchIcalText(initialUrl: string): Promise<string> {
  let target = await assertSafeFetchUrl(initialUrl);
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(target, {
      headers: { "User-Agent": "Modernova/1.0 (+ical-sync)" },
      // feeds change; never serve a stale cached copy
      cache: "no-store",
      // follow redirects ourselves so each Location is SSRF-checked
      redirect: "manual",
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) throw new Error(`HTTP ${res.status}`);
      target = await assertSafeFetchUrl(new URL(location, target).toString());
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  }
  throw new Error("Too many redirects");
}

export async function fetchFeed(url: string): Promise<IcalEvent[]> {
  let text: string;
  try {
    text = await fetchIcalText(url);
  } catch (e) {
    throw new Error(
      `Could not fetch iCal feed: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  const parsed = ical.sync.parseICS(text);
  const events: IcalEvent[] = [];
  for (const key of Object.keys(parsed)) {
    const comp = parsed[key];
    if (!comp || comp.type !== "VEVENT") continue;
    const ev = comp as VEvent;
    if (!ev.uid || !ev.start || !ev.end) continue;
    events.push({
      uid: String(ev.uid),
      start: toIsoDate(ev.start as Date),
      end: toIsoDate(ev.end as Date),
      summary: ev.summary ? String(ev.summary) : null,
    });
  }
  return events;
}
