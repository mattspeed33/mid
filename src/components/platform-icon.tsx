import type { Platform } from "@/lib/types";

// Each reservation source renders its real logo. Airbnb and Furnished Finder use
// their brand app icons; VRBO/Direct/Other are house-styled rounded tiles in the
// same square language so the set reads as one family. These replace the old
// color dot only — calendar bars and the record-header tint still use
// platformColor() for their hue.
const PLATFORM_ICON: Record<Platform, string> = {
  Airbnb: "/platforms/airbnb.jpg",
  "Furnished Finder": "/platforms/furnished-finder.jpeg",
  VRBO: "/platforms/vrbo.svg",
  Direct: "/platforms/direct.svg",
  Other: "/platforms/other.svg",
};

export function PlatformIcon({
  platform,
  size = 16,
}: {
  platform: Platform;
  size?: number;
}) {
  return (
    // Tiny static brand tiles — a plain img keeps them crisp without the
    // next/image loader overhead.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={PLATFORM_ICON[platform]}
      alt={platform}
      className="shrink-0 rounded-[4px] object-cover ring-1 ring-line/60"
      style={{ width: size, height: size }}
    />
  );
}
