import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { ToastProvider } from "@/components/Toast";
import { env } from "@/lib/env";
import "./globals.css";

const description =
  "A smart everyday vault. Write one sentence about a warranty, a remedy that works, a spare part or a gift idea — FilRouge brings it back at the right time.";

export const metadata: Metadata = {
  metadataBase: new URL(env.BETTER_AUTH_URL),
  title: { default: "FilRouge — Note it once. Recall it when it matters.", template: "%s · FilRouge" },
  description,
  applicationName: "FilRouge",
  openGraph: { type: "website", siteName: "FilRouge", title: "FilRouge — Note it once. Recall it when it matters.", description },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F9FAFB" },
    { media: "(prefers-color-scheme: dark)", color: "#0B0F17" },
  ],
};

// Runs before first paint so the theme never flashes. Cookie: light | dark | system (default).
const themeScript = `(function(){try{var m=document.cookie.match(/(?:^|; )fr-theme=(\\w+)/);var t=m?m[1]:"system";var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const theme = (await cookies()).get("fr-theme")?.value;
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable}${theme === "dark" ? " dark" : ""}`}
      suppressHydrationWarning
    >
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
