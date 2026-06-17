// medianOS logo: the wordmark lockup (median 700 + orange bar + os 400, Space Mono)
// and the boxplot mark (two end bounds + the orange median bar on an ink tile).

export function MedianWordmark({
  size = 22,
  reversed = false,
}: {
  size?: number;
  reversed?: boolean;
}) {
  return (
    <span
      className="inline-flex items-center"
      style={{
        fontSize: size,
        color: reversed ? "#f4f2ee" : "var(--color-ink)",
        fontFamily: "var(--font-space-mono)",
        lineHeight: 1,
      }}
    >
      <span style={{ fontWeight: 700, letterSpacing: "-0.03em" }}>median</span>
      <span
        aria-hidden
        style={{
          display: "inline-block",
          width: "0.12em",
          height: "0.96em",
          background: "#ff6a3d",
          borderRadius: "0.06em",
          margin: "0 0.2em",
          transform: "translateY(0.06em)",
        }}
      />
      <span style={{ fontWeight: 400, letterSpacing: "-0.03em" }}>os</span>
    </span>
  );
}

export function MedianMark({
  size = 28,
  tile = true,
}: {
  size?: number;
  tile?: boolean;
}) {
  const glyph = (
    <svg
      width={tile ? Math.round(size * 0.6) : size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden
    >
      <line
        x1="9"
        y1="10.5"
        x2="9"
        y2="21.5"
        stroke={tile ? "#fff" : "currentColor"}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <line
        x1="23"
        y1="10.5"
        x2="23"
        y2="21.5"
        stroke={tile ? "#fff" : "currentColor"}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <rect x="14.4" y="9" width="3.2" height="14" rx="1.6" fill="#ff6a3d" />
    </svg>
  );
  if (!tile) return glyph;
  return (
    <span
      className="inline-flex items-center justify-center"
      style={{
        width: size,
        height: size,
        borderRadius: 12,
        background: "#1a1916",
      }}
    >
      {glyph}
    </span>
  );
}
