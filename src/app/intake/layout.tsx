import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "../portal/portal.css";
import "./intake.css";

// The public guest-details form. Reuses the booking portal's skin (`.gp-scope`
// re-points the design tokens, so the same utilities pick up the white canvas
// and Plus Jakarta type) because the guest already saw that surface when they
// requested the booking — this is the same conversation, not a new brand.
//
// Renders a <div>, not <html>/<body>: the root layout owns those, and it
// already drops the operator sidebar for signed-out visitors.
const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "A few details",
  // Nothing here should ever surface in search results.
  robots: { index: false, follow: false },
};

export default function IntakeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className={`${jakarta.variable} gp-scope gi-scope`}>{children}</div>
  );
}
