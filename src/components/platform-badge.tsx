import type { Platform, ReservationStatus } from "@/lib/types";

const PLATFORM_COLOR: Record<Platform, string> = {
  Airbnb: "oklch(0.62 0.17 20)", // coral
  "Furnished Finder": "oklch(0.6 0.13 160)", // teal
  VRBO: "oklch(0.58 0.14 250)", // blue
  Direct: "oklch(0.6 0.12 290)", // violet
  Other: "var(--color-faint)",
};

export function platformColor(p: Platform): string {
  return PLATFORM_COLOR[p];
}

export function PlatformBadge({ platform }: { platform: Platform }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-ink">
      <span
        className="h-2 w-2 rounded-full"
        style={{ backgroundColor: PLATFORM_COLOR[platform] }}
      />
      {platform}
    </span>
  );
}

const STATUS_COLOR: Record<ReservationStatus, string> = {
  Inquiry: "var(--color-faint)",
  Confirmed: "var(--color-accent)",
  Active: "var(--color-income)",
  Completed: "var(--color-muted)",
  Cancelled: "var(--color-expense)",
};

export function ReservationStatusBadge({
  status,
}: {
  status: ReservationStatus;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-muted">
      <span
        className="h-2 w-2 rounded-full"
        style={{ backgroundColor: STATUS_COLOR[status] }}
      />
      {status}
    </span>
  );
}
