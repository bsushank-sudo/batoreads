import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import { ThemeProvider } from "next-themes";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "BatoReads — Manga Shelf & Community",
  description:
    "Hand-picked manga from @batoreads, plus a reader community: build your own shelf, rate what you read, import your MyAnimeList list and discover what others are reading. No email, no trackers — your lists live on your device.",
};

// viewport-fit=cover is what makes env(safe-area-inset-*) resolve to real
// values on notched iPhones — without it the tab bar's bottom padding and
// the footer's safe-area insets silently compute to 0. themeColor paints
// the browser chrome (mobile URL bar) in the site's own zinc-950.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#09090b",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${geistSans.variable} font-sans antialiased bg-zinc-950 text-zinc-100`}>
        <ThemeProvider attribute="class" forcedTheme="dark" enableSystem={false}>
          {children}
          <Toaster richColors position="bottom-right" closeButton />
        </ThemeProvider>
      </body>
    </html>
  );
}
