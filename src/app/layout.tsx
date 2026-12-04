import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import "./globals.css";
import { StorageErrorBanner } from "@/components/shell/StorageErrorBanner";
import { ThemeProvider } from "@/components/shell/ThemeProvider";

// Every response carries its own CSP nonce (minted in src/proxy.ts), so HTML is rendered per request.
// Reading headers() below already opts the tree into dynamic rendering; this export keeps that explicit,
// so removing the nonce read can never silently switch the app to cached HTML with a stale nonce.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  metadataBase: new URL("https://schemweave.vercel.app"),
  title: { default: "SCHEMWEAVE: Weave your documents into software", template: "%s | SCHEMWEAVE" },
  description: "Your documents. Your business logic. Your next application. A local-first workspace that turns business documents into deterministic, reviewable software.",
  openGraph: {
    title: "SCHEMWEAVE",
    description: "Weave your documents into software.",
    images: [{ url: "/brand/og.png", width: 1200, height: 630, alt: "SCHEMWEAVE: Your documents. Your business logic. Your next application." }],
    type: "website",
  },
  twitter: { card: "summary_large_image", title: "SCHEMWEAVE", description: "Weave your documents into software.", images: ["/brand/og.png"] },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8f8fb" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0b14" },
  ],
};

/**
 * Runs before first paint. A stored theme that is not light, dark or system is discarded so that
 * next-themes falls back to the system preference (Requirement 12.11).
 */
const SANITIZE_THEME_SCRIPT =
  "try{var v=localStorage.getItem('theme');if(v!==null&&v!=='light'&&v!=='dark'&&v!=='system'){localStorage.removeItem('theme')}}catch(e){}";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: SANITIZE_THEME_SCRIPT }} />
      </head>
      <body>
        <ThemeProvider nonce={nonce}>
          <StorageErrorBanner />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
