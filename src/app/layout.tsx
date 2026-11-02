import type { Metadata } from "next";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { UpdateNotifier } from "@/components/UpdateNotifier";
import "./globals.css";

// The V8 prototype declares its faces by name only ("Inter", "JetBrains Mono")
// with no @font-face rule, so the browser resolves them against the machine's
// installed fonts. `--font-sans` / `--font-mono` in globals.css repeat those
// literal stacks: loading the faces here would render a different text face
// than the prototype on machines where they are not installed.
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
