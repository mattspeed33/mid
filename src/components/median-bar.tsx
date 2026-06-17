// The median bar — medianOS's atomic element. A small vertical orange rounded bar,
// reused as a list bullet, the active-nav marker, a section divider, and a blinking
// "live" cursor. One element, used everywhere.

export function MedianBar({
  variant = "bullet",
  active = true,
  className = "",
}: {
  variant?: "bullet" | "marker" | "cursor";
  active?: boolean; // marker: false reserves the same width transparent (no shift)
  className?: string;
}) {
  const dims =
    variant === "cursor"
      ? { width: 11, height: 24, radius: 1 }
      : variant === "marker"
        ? { width: 3, height: 16, radius: 2 }
        : { width: 3, height: 15, radius: 2 };
  return (
    <span
      aria-hidden
      className={`${variant === "cursor" ? "median-cursor " : ""}inline-block shrink-0 ${className}`}
      style={{
        width: dims.width,
        height: dims.height,
        borderRadius: dims.radius,
        background: active ? "var(--color-accent)" : "transparent",
      }}
    />
  );
}

// A 1px rule carrying the median mark at its center.
export function MedianDivider({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center ${className}`} aria-hidden>
      <div className="h-px flex-1" style={{ background: "var(--color-line)" }} />
      <MedianBar variant="marker" className="mx-2.5" />
      <div className="h-px flex-1" style={{ background: "var(--color-line)" }} />
    </div>
  );
}

// "working▌" — the median bar blinking like a terminal caret for live/loading.
export function MedianCursorText({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center ${className}`}>
      {children}
      <MedianBar variant="cursor" className="ml-1.5" />
    </span>
  );
}
