import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./portal.css";

// The public guest portal gets its own light, Airbnb-style skin — decoupled from
// the medianOS operator theme. Plus Jakarta Sans stands in for Airbnb's "Cereal";
// portal.css re-tints the design tokens inside `.gp-scope` so the existing utility
// classes (text-ink, .card, .btn-accent…) pick up the fresh palette automatically.
// Plus Jakarta Sans is a variable font, so no explicit weights are needed.
const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Book your stay",
};

export default function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className={`${jakarta.variable} gp-scope`}>{children}</div>;
}
