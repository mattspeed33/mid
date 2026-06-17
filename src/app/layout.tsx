import type { Metadata } from "next";
import { Newsreader, Hanken_Grotesk } from "next/font/google";
import "./globals.css";
import { ClerkProvider } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { Sidebar } from "@/components/sidebar";
import { CommandPalette } from "@/components/command-palette";
import { getSettings } from "@/actions/settings";
import { unreadThreadCount } from "@/actions/inbox";

// Terra journal theme: Newsreader (serif) for display/headings + Hanken Grotesk
// (sans) for UI/body.
const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
});
const hanken = Hanken_Grotesk({
  variable: "--font-hanken",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Modernova",
  description: "AI GTM CRM for mid-term rental operators",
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
  const inboxUnread = userId ? await unreadThreadCount() : 0;
  return (
    <ClerkProvider>
      <html
        lang="en"
        className={`${newsreader.variable} ${hanken.variable} h-full`}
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
