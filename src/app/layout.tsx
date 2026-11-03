import type { Metadata } from "next";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { UpdateNotifier } from "@/components/UpdateNotifier";
import "./globals.css";

// The UI face is one of the bundled variable fonts in public/fonts, swapped
// from Settings -> Appearance through `--font-ui`. Preload all three so the
// swap is instant; `--font-mono` stays the system mono stack.
export const metadata: Metadata = {
  title: "Foleyard",
  description: "Local audio library manager for sound effects and music.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark h-full antialiased">
      <head>
        <link
          rel="preload"
          href="/fonts/tessera.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/halden.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/beacon.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body className="flex min-h-full flex-col font-sans">
        <TooltipProvider>
          {children}
          <Toaster />
          <UpdateNotifier />
        </TooltipProvider>
      </body>
    </html>
  );
}
