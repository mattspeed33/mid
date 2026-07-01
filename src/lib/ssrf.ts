import "server-only";
import dns from "node:dns/promises";
import net from "node:net";

// SSRF guard for server-side fetches of user-supplied URLs (iCal feeds). An
// operator supplies a feed URL that the server fetches on a schedule, so without
// this an operator (a semi-trusted external user) could point the server at cloud
// metadata (169.254.169.254), localhost, or internal-only services.
//
// The guard: enforce an http(s) scheme, reject embedded credentials, then resolve
// the host via DNS and reject any address in a private / loopback / link-local /
// reserved range. Blocks known-internal hostnames outright. Callers re-run this on
// every redirect hop so a public URL can't 302 into an internal one.
//
// Residual risk: a determined attacker could DNS-rebind between this check and the
// actual connect (TOCTOU). For our threat model — semi-trusted operators, not
// rebinding infrastructure — resolve-and-check plus per-hop revalidation is a
// proportionate mitigation, not a complete one.

export class BlockedUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlockedUrlError";
  }
}

const BLOCKED_HOSTNAMES = new Set(["localhost", "metadata.google.internal", "metadata"]);

// True for any IPv4/IPv6 literal that isn't a normal public unicast address.
function isPrivateAddress(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) {
    const p = ip.split(".").map(Number);
    if (p.some((n) => Number.isNaN(n))) return true;
    if (p[0] === 0) return true; // "this" network
    if (p[0] === 10) return true; // private
    if (p[0] === 127) return true; // loopback
    if (p[0] === 169 && p[1] === 254) return true; // link-local (incl. metadata)
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true; // private
    if (p[0] === 192 && p[1] === 168) return true; // private
    if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return true; // CGNAT 100.64/10
    if (p[0] === 192 && p[1] === 0 && p[2] === 0) return true; // IETF protocol
    if (p[0] >= 224) return true; // multicast (224/4) + reserved (240/4)
    return false;
  }
  if (kind === 6) {
    const a = ip.toLowerCase();
    if (a === "::1" || a === "::") return true; // loopback / unspecified
    if (a.startsWith("fe80")) return true; // link-local
    if (a.startsWith("fc") || a.startsWith("fd")) return true; // unique-local fc00::/7
    const mapped = a.match(/(?:::ffff:)(\d+\.\d+\.\d+\.\d+)$/); // IPv4-mapped
    if (mapped) return isPrivateAddress(mapped[1]);
    return false;
  }
  return true; // not a valid IP literal → block
}

// Validate a user-supplied URL is safe to fetch server-side. Returns the parsed
// URL on success; throws BlockedUrlError (with a user-safe message) otherwise.
export async function assertSafeFetchUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new BlockedUrlError("Enter a valid URL (starting with https://).");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new BlockedUrlError("URL must use http or https.");
  }
  if (url.username || url.password) {
    throw new BlockedUrlError("URL must not contain a username or password.");
  }

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || BLOCKED_HOSTNAMES.has(host)) {
    throw new BlockedUrlError("That host is not allowed.");
  }

  // Literal IP host: check it directly. Hostname: resolve every A/AAAA record and
  // block if ANY resolves into a private range (a host can publish both).
  let addresses: string[];
  if (net.isIP(host)) {
    addresses = [host];
  } else {
    try {
      addresses = (await dns.lookup(host, { all: true })).map((r) => r.address);
    } catch {
      throw new BlockedUrlError("Could not resolve that host.");
    }
  }
  if (!addresses.length || addresses.some(isPrivateAddress)) {
    throw new BlockedUrlError("That host resolves to a blocked (internal) address.");
  }
  return url;
}
