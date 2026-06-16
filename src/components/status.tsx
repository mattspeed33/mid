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
  success: { bg: "#E7ECE2", fg: "#5C7355" }, // sage
  negative: { bg: "#F7E7DD", fg: "#B5503B" }, // loss
  info: { bg: "#EFEAF6", fg: "#6F5896" }, // purple
  pending: { bg: "#FBEFC9", fg: "#8A6D1F" }, // amber
  neutral: { bg: "#F1EADC", fg: "#8A8072" }, // cream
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
  success: { bg: "#E7ECE2", fg: "#5C7355" }, // sage
  info: { bg: "#EFEAF6", fg: "#6F5896" }, // purple
  warm: { bg: "#FBEFC9", fg: "#8A6D1F" }, // amber
  income: { bg: "#E7ECE2", fg: "#5C7355" }, // sage
  expense: { bg: "#F7E7DD", fg: "#B5503B" }, // loss
  neutral: { bg: "#F1EADC", fg: "#8A8072" }, // cream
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
