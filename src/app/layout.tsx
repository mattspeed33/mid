import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ClerkProvider } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { Sidebar } from "@/components/sidebar";
import { getSettings } from "@/actions/settings";
import { unreadThreadCount } from "@/actions/inbox";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Modernova",
  description: "Property hub and expense tracking",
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
      <html lang="en" className={`${inter.variable} h-full`}>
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
              <main className="flex-1 overflow-x-hidden">{children}</main>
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
