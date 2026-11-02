import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { UpdateNotifier } from "@/components/UpdateNotifier";
import "./globals.css";

// The V8 prototype's UI faces: Inter for text, JetBrains Mono for lengths and
// keys. `next/font` self-hosts both at build time and exposes them as CSS
// variables, so `--font-sans` / `--font-mono` in globals.css name the same
// faces the prototype declares with no runtime CDN request.
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-jetbrains-mono",
});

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
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable} dark h-full antialiased`}
    >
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
