// Shared status vocabulary for the re-themed UI: a small tinted status glyph
// (the green-check / gray-✕ / blue-search marks from the reference) and a soft
// pill badge. Used across the dashboard activity feed, tables, and records so
// outcomes read the same everywhere.

import type { ReactNode } from "react";

export type StatusTone =
  | "success"
  | "negative"
  | "info"
  | "pending"
  | "neutral";

const GLYPH_COLOR: Record<StatusTone, { bg: string; fg: string }> = {
  success: { bg: "#EAF1E7", fg: "#4F6B4A" }, // live green
  negative: { bg: "#FBE7DE", fg: "#C24A20" }, // needs you / loss
  info: { bg: "#EEECE6", fg: "#6B6A66" }, // slate (enriched / neutral info)
  pending: { bg: "#FBE7DE", fg: "#C24A20" }, // needs you
  neutral: { bg: "#EEECE6", fg: "#6B6A66" }, // slate
};

export function StatusIcon({
  tone,
  size = 20,
}: {
  tone: StatusTone;
  size?: number;
}) {
  const { bg, fg } = GLYPH_COLOR[tone];
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full"
      style={{ width: size, height: size, backgroundColor: bg, color: fg }}
    >
      <svg
        viewBox="0 0 16 16"
        width={size * 0.62}
        height={size * 0.62}
        fill="none"
      >
        <Glyph tone={tone} />
      </svg>
    </span>
  );
}

function Glyph({ tone }: { tone: StatusTone }) {
  const p = {
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    fill: "none",
  };
  switch (tone) {
    case "success":
      return <path d="M3.5 8.5l3 3 6-6.5" {...p} />;
    case "negative":
      return <path d="M5 5l6 6M11 5l-6 6" {...p} />;
    case "info":
      return (
        <>
          <circle cx="7" cy="7" r="4" {...p} />
          <path d="M10 10l3 3" {...p} />
        </>
      );
    case "pending":
      return (
        <>
          <circle cx="8" cy="8" r="5.2" {...p} />
          <path d="M8 5v3.2l2 1.4" {...p} />
        </>
      );
    case "neutral":
      return <circle cx="8" cy="8" r="2.4" fill="currentColor" stroke="none" />;
  }
}

/* ---------- soft pill badge ---------- */

export type BadgeTone =
  | "success"
  | "info"
  | "warm"
  | "income"
  | "expense"
  | "neutral";

const BADGE: Record<BadgeTone, { bg: string; fg: string }> = {
  success: { bg: "#EAF1E7", fg: "#4F6B4A" }, // live green
  info: { bg: "#EEECE6", fg: "#6B6A66" }, // slate
  warm: { bg: "#FBE7DE", fg: "#C24A20" }, // needs you
  income: { bg: "#EAF1E7", fg: "#4F6B4A" }, // live green
  expense: { bg: "#FBE7DE", fg: "#C24A20" }, // loss
  neutral: { bg: "#EEECE6", fg: "#6B6A66" }, // slate
};

export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: BadgeTone;
  children: ReactNode;
}) {
  const { bg, fg } = BADGE[tone];
  return (
    <span
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] font-medium tabular-nums"
      style={{ backgroundColor: bg, color: fg }}
    >
      {children}
    </span>
  );
}

/* ---------- A–D quality grade ---------- */

// Warm-palette tints for the lead-fit grades (green = A → terracotta = D), plus a
// muted "not scored" swatch. Shared by the pipeline card, list, and lead detail.
export const GRADE_COLOR: Record<"A" | "B" | "C" | "D", { bg: string; fg: string }> = {
  A: { bg: "#E4EFDF", fg: "#4F6B4A" },
  B: { bg: "#EEF0DF", fg: "#6F7A3F" },
  C: { bg: "#F6E7D3", fg: "#9C6B22" },
  D: { bg: "#FBE0D6", fg: "#C24A20" },
};
export const NO_GRADE = { bg: "#EEECE6", fg: "#9B9A95" };

// An inline "label grade" pill, e.g. "Fit A" / "Vacancy B".
export function GradePill({
  grade,
  label,
}: {
  grade: "A" | "B" | "C" | "D" | null;
  label?: string;
}) {
  const c = grade ? GRADE_COLOR[grade] : NO_GRADE;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] font-semibold"
      style={{ backgroundColor: c.bg, color: c.fg }}
    >
      {label ? `${label} ${grade ?? "—"}` : (grade ?? "—")}
    </span>
  );
}
