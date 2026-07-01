import "server-only";

// Area-level geocoding for the guest portal map. We geocode the *area* string
// (city / neighborhood, with the leading street segment dropped) rather than the
// exact address — the portal only ever shows an approximate location until a
// booking is confirmed. Uses OpenStreetMap's Nominatim (no API key, no billing).
//
// Nominatim usage policy: send a descriptive User-Agent, one request at a time,
// and cache results. Callers persist the returned coordinates so each property is
// geocoded at most once.

export interface LatLng {
  lat: number;
  lng: number;
}

// A descriptive UA is required by Nominatim's policy. Allow an override via env so
// operators can point at a self-hosted instance / set a contact address.
const NOMINATIM_URL =
  process.env.NOMINATIM_URL ?? "https://nominatim.openstreetmap.org/search";
const USER_AGENT =
  process.env.NOMINATIM_USER_AGENT ??
  "medianOS-guest-portal (https://github.com/medianos)";

export async function geocodeArea(area: string): Promise<LatLng | null> {
  const q = area.trim();
  if (!q) return null;
  try {
    const url = `${NOMINATIM_URL}?format=json&limit=1&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, "Accept-Language": "en" },
      // Best-effort: never let a slow geocoder stall a portal page load.
      signal: AbortSignal.timeout(4000),
      cache: "force-cache",
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ lat: string; lon: string }>;
    const hit = rows[0];
    if (!hit) return null;
    const lat = Number(hit.lat);
    const lng = Number(hit.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng };
  } catch {
    // Timeout, network error, or unexpected payload — the property simply renders
    // without a map pin.
    return null;
  }
}

// Deterministic ~few-hundred-meter offset keyed on the property id, so multiple
// listings that geocode to the same city centroid don't stack on one point. Same
// id always yields the same offset (stable across reloads). Not security-relevant.
export function jitter({ lat, lng }: LatLng, seed: string): LatLng {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Two independent angles/magnitudes from the hash → an offset within ~±0.012°
  // (~1.3km) of the centroid, keeping the cluster believable but separated.
  const a = ((h >>> 0) % 360) * (Math.PI / 180);
  const r = (((h >>> 9) % 100) / 100) * 0.012 + 0.002;
  return { lat: lat + Math.sin(a) * r, lng: lng + Math.cos(a) * r };
}
