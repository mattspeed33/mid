// Soft tinted select-pill — Attio's select-attribute style: a low-chroma tinted
// background with a darker same-hue label, no border. Color is derived from the
// value so a given option is always the same color across rows (Notion/Hospitable
// familiarity, kept restrained). Tint oklch(0.94 0.04 H) + text oklch(0.42 0.10 H)
// clears 4.5:1 within any hue.

// Tuned hues for the known utility types so they read like the familiar palette;
// everything else hashes to a stable hue.
const HUE: Record<string, number> = {
  Water: 232,
  Electric: 85,
  Gas: 45,
  Sewer: 200,
  Trash: 60,
  Internet: 285,
  "Pest Control": 20,
  Lawn: 145,
  HOA: 320,
};

const NEUTRAL = new Set(["Other", "", "—", "None"]);

function hashHue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

export function tagHue(value: string): number | null {
  if (NEUTRAL.has(value)) return null;
  return HUE[value] ?? hashHue(value.toLowerCase());
}

export function Pill({
  value,
  dot = false,
}: {
  value: string | null | undefined;
  dot?: boolean;
}) {
  if (!value) return <span className="text-muted">—</span>;
  const hue = tagHue(value);
  const style =
    hue == null
      ? { backgroundColor: "var(--color-hover)", color: "var(--color-muted)" }
      : {
          backgroundColor: `oklch(0.94 0.04 ${hue})`,
          color: `oklch(0.42 0.1 ${hue})`,
        };
  return (
    <span
      className="inline-flex max-w-full items-center gap-1 truncate rounded px-1.5 py-0.5 text-[12px] font-medium"
      style={style}
    >
      {dot && hue != null && (
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: `oklch(0.6 0.14 ${hue})` }}
        />
      )}
      <span className="truncate">{value}</span>
    </span>
  );
}
