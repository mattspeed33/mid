// Guest-intake validation and formatting. Pure functions, no server imports —
// the form component and the submit action both import this, so the guest can
// never see one rule in the browser and hit a different one on submit.

export const MAX_DOC_BYTES = 8 * 1024 * 1024; // 8 MB (server actions cap at 12)

export const ALLOWED_DOC_TYPES = [
  "image/jpeg",
  "image/png",
  "image/heic",
  "image/heif",
  "image/webp",
  "application/pdf",
] as const;

const DOC_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

export function docExtension(contentType: string): string {
  return DOC_EXT[contentType] ?? "bin";
}

export function isAllowedDocType(contentType: string): boolean {
  return (ALLOWED_DOC_TYPES as readonly string[]).includes(contentType);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Names the actual problem — "that file is 14.2 MB" beats "invalid file".
export function docError(file: {
  type: string;
  size: number;
}): string | null {
  if (!isAllowedDocType(file.type))
    return "That file type isn't supported. Please upload a JPG, PNG, HEIC or PDF.";
  if (file.size > MAX_DOC_BYTES)
    return `That file is ${formatBytes(file.size)}. Please upload one under ${formatBytes(MAX_DOC_BYTES)}.`;
  if (file.size === 0) return "That file looks empty. Try picking it again.";
  return null;
}

/* ---------- Phone ---------- */

export function phoneDigits(raw: string): string {
  const d = raw.replace(/\D/g, "");
  // Tolerate a leading US country code so a pasted +1 number still validates.
  return d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
}

// Progressive US formatting, safe to run on every keystroke: it never adds
// punctuation the guest hasn't "reached" yet, so the caret doesn't jump.
export function formatUsPhone(raw: string): string {
  const d = phoneDigits(raw).slice(0, 10);
  if (d.length === 0) return "";
  if (d.length < 4) return `(${d}`;
  if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

export function phoneError(raw: string, label = "phone number"): string | null {
  const d = phoneDigits(raw);
  if (d.length === 0) return `Please enter a ${label}.`;
  if (d.length !== 10) return `That ${label} needs 10 digits.`;
  return null;
}

/* ---------- Date of birth ---------- */

export const MIN_AGE = 18;

// Real-calendar check: Date rolls Feb 30 into March, so round-tripping the
// parts is what actually rejects it.
function isRealDate(y: number, m: number, d: number): boolean {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function ageOn(dobIso: string, on: Date = new Date()): number {
  const [y, m, d] = dobIso.split("-").map(Number);
  let age = on.getUTCFullYear() - y;
  const beforeBirthday =
    on.getUTCMonth() + 1 < m ||
    (on.getUTCMonth() + 1 === m && on.getUTCDate() < d);
  if (beforeBirthday) age -= 1;
  return age;
}

export function dobToIso(month: string, day: string, year: string): string {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function dobError(
  month: string,
  day: string,
  year: string,
): string | null {
  if (!month || !day || !year) return "Please fill in all three boxes.";
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d))
    return "Please use numbers only.";
  if (year.length !== 4) return "Please enter a four-digit year.";
  if (m < 1 || m > 12) return "That month doesn't look right.";
  if (d < 1 || d > 31) return "That day doesn't look right.";
  if (!isRealDate(y, m, d)) return "That date doesn't exist — check the day.";
  const iso = dobToIso(month, day, year);
  if (Date.parse(`${iso}T00:00:00Z`) > Date.now())
    return "That date is in the future.";
  const age = ageOn(iso);
  if (age < MIN_AGE) return `You need to be ${MIN_AGE} or older to book.`;
  if (age > 120) return "That year doesn't look right.";
  return null;
}

// Server-side equivalent for an already-assembled ISO string.
export function dobIsoError(iso: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return "That date of birth isn't valid.";
  return dobError(m[2], m[3], m[1]);
}

export function requiredText(
  value: string,
  message: string,
  max = 120,
): string | null {
  const t = value.trim();
  if (!t) return message;
  if (t.length > max) return `Please keep this under ${max} characters.`;
  return null;
}
