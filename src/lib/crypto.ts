import "server-only";
import crypto from "node:crypto";

// AES-256-GCM at-rest encryption for secrets (Gmail tokens, Stripe keys).
// TOKEN_ENC_KEY is a 32-byte key as hex (64 chars) or base64. It is REQUIRED in
// production: encryptSecret refuses to store plaintext when NODE_ENV==="production"
// and no valid key is set (fail closed). In dev, a missing key falls back to
// plaintext for convenience — but a key that is *present yet malformed* is always
// a hard error, in every environment, since that's an unambiguous misconfiguration.

function key(): Buffer | null {
  const raw = process.env.TOKEN_ENC_KEY;
  if (!raw) return null; // truly unset — handled per-environment by the callers
  const buf = /^[0-9a-fA-F]{64}$/.test(raw)
    ? Buffer.from(raw, "hex")
    : Buffer.from(raw, "base64");
  if (buf.length !== 32) {
    throw new Error(
      `TOKEN_ENC_KEY must be a 32-byte key (64 hex chars or base64); got ${buf.length} bytes.`,
    );
  }
  return buf;
}

const PREFIX = "enc:v1:";

export function encryptSecret(plain: string): string {
  const k = key();
  if (!k) {
    // No key configured. Never silently store a secret in plaintext in prod.
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "TOKEN_ENC_KEY is not set — refusing to store a secret in plaintext. " +
          "Set a 32-byte TOKEN_ENC_KEY (64 hex chars or base64) in this environment.",
      );
    }
    return plain; // dev convenience only
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", k, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${ct.toString("base64")}`;
}

export function decryptSecret(stored: string): string {
  if (!stored.startsWith(PREFIX)) return stored; // plaintext (pre-encryption / dev)
  const k = key();
  if (!k) throw new Error("TOKEN_ENC_KEY not set but value is encrypted");
  const [ivb, tagb, ctb] = stored.slice(PREFIX.length).split(":");
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    k,
    Buffer.from(ivb, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tagb, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(ctb, "base64")),
    decipher.final(),
  ]).toString("utf8");
}
