import "server-only";
import crypto from "node:crypto";

// AES-256-GCM at-rest encryption for secrets (Gmail refresh tokens). TOKEN_ENC_KEY
// is a 32-byte key as hex (64 chars) or base64. If unset, values are stored as
// plaintext (dev convenience) — set it in any real deployment.

function key(): Buffer | null {
  const raw = process.env.TOKEN_ENC_KEY;
  if (!raw) return null;
  const buf = /^[0-9a-fA-F]{64}$/.test(raw)
    ? Buffer.from(raw, "hex")
    : Buffer.from(raw, "base64");
  return buf.length === 32 ? buf : null;
}

const PREFIX = "enc:v1:";

export function encryptSecret(plain: string): string {
  const k = key();
  if (!k) return plain; // no key configured → store as-is (dev)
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
