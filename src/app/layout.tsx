import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Sidebar } from "@/components/sidebar";
import { getSettings } from "@/actions/settings";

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
  const settings = await getSettings();
  return (
    <html lang="en" className={`${inter.variable} h-full`}>
      <body className="flex min-h-full">
        <Sidebar
          brand={{
            name: settings.company_name,
            subtitle: settings.company_subtitle,
          }}
        />
        <main className="flex-1 overflow-x-hidden">{children}</main>
      </body>
    </html>
  );
}
