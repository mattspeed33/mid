import type { Metadata } from "next";
import { Space_Mono, Space_Grotesk, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";
import { ClerkProvider } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { Sidebar } from "@/components/sidebar";
import { CommandPalette } from "@/components/command-palette";
import { getSettings } from "@/actions/settings";
import { unreadConversationCount } from "@/actions/inbox";
import { pendingTurnoverCount } from "@/actions/turnovers";
import { pendingRequestCount } from "@/actions/booking-requests";
import { failedPaymentCount } from "@/actions/payments";

// medianOS type: Space Mono (display + numbers), Space Grotesk (UI/body),
// IBM Plex Mono (micro labels / eyebrows).
const spaceMono = Space_Mono({
  variable: "--font-space-mono",
  subsets: ["latin"],
  weight: ["400", "700"],
});
const spaceGrotesk = Space_Grotesk({
  variable: "--font-grotesk",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});
const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "medianOS",
  description: "The operating system for the middle.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // The app shell (sidebar + scoped data) renders only for signed-in users.
  // Unauthenticated requests to app routes are bounced by proxy.ts; the only
  // pages that render signed-out are /sign-in and /sign-up.
  const { userId } = await auth();
  const settings = userId ? await getSettings() : null;
  const inboxUnread = userId ? await unreadConversationCount() : 0;
  const pendingTurnovers = userId ? await pendingTurnoverCount() : 0;
  const pendingRequests = userId ? await pendingRequestCount() : 0;
  const failedPayments = userId ? await failedPaymentCount() : 0;
  return (
    <ClerkProvider>
      <html
        lang="en"
        className={`${spaceMono.variable} ${spaceGrotesk.variable} ${plexMono.variable} h-full`}
      >
        <body className="flex min-h-full">
          {settings ? (
            <>
              <Sidebar
                brand={{
                  name: settings.company_name,
                  subtitle: settings.company_subtitle,
                }}
                inboxUnread={inboxUnread}
                pendingTurnovers={pendingTurnovers}
                pendingRequests={pendingRequests}
                failedPayments={failedPayments}
              />
              <main className="app-main flex-1 overflow-x-hidden">
                {children}
              </main>
              <CommandPalette />
            </>
          ) : (
            <main className="flex min-h-full flex-1 items-center justify-center">
              {children}
            </main>
          )}
        </body>
      </html>
    </ClerkProvider>
  );
}
