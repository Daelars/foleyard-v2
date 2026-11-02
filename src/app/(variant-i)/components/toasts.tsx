"use client";

import { useEffect, useState } from "react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

/**
 * app-v3 toast host.
 *
 * The root layout already mounts the global Sonner Toaster and the
 * UpdateNotifier. While this route is mounted we set
 * `data-variant-i-toasts` on <body> (the root Toaster in
 * `src/components/ui/sonner.tsx` checks it and renders nothing), and mount
 * our own Toaster. Sonner's emitter is global, so every existing app/hook
 * notification (scan, favorites, bulk actions, update notifier…) renders
 * exactly once, with V8's treatment: one line above the player, Undo in the
 * accent when the caller supplies an action. Leaving the route removes the
 * attribute and the original presentation resumes.
 */
export function VariantIToastHost({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    document.body.setAttribute("data-variant-i-toasts", "");
    return () => {
      document.body.removeAttribute("data-variant-i-toasts");
    };
  }, []);

  return (
    <>
      {children}
      <VariantIToaster />
    </>
  );
}

/** The player marks its fixed slot; the toast line sits just above it. */
function usePlayerPresent() {
  const [present, setPresent] = useState(false);

  useEffect(() => {
    const read = () => setPresent(Boolean(document.querySelector("[data-fy-player]")));
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return present;
}

/** One line, 32px, the verb or Undo at the right. */
export function VariantIToaster(props: ToasterProps) {
  const playerPresent = usePlayerPresent();

  return (
    <Sonner
      theme="dark"
      className="vi-toast-host"
      position="bottom-center"
      offset={{ bottom: playerPresent ? 152 : 16 }}
      mobileOffset={{ bottom: playerPresent ? 152 : 16 }}
      duration={3600}
      gap={8}
      closeButton={false}
      toastOptions={{
        classNames: {
          toast:
            "!h-8 !w-auto !min-w-0 !max-w-[min(560px,calc(100vw_-_32px))] !items-center !gap-2.5 !rounded-full !border !border-[var(--fy-line-strong)] !bg-[#1e1e24]/95 !px-3.5 !py-0 !shadow-[0_8px_24px_rgba(0,0,0,0.4)]",
          title:
            "!truncate !text-[12.5px] !font-normal !leading-normal !text-[var(--fy-text-1)]",
          description:
            "!m-0 !truncate !text-[12px] !leading-normal !text-[var(--fy-text-3)]",
          content: "!gap-1.5",
          icon: "!hidden",
          actionButton:
            "!h-7 !border-0 !bg-transparent !px-1.5 !text-[12px] !font-medium !text-[var(--fy-accent)] hover:!text-[var(--fy-accent-hover)]",
          cancelButton:
            "!h-7 !border-0 !bg-transparent !px-1.5 !text-[12px] !text-[var(--fy-text-3)] hover:!text-[var(--fy-text-1)]",
          closeButton: "!hidden",
        },
      }}
      style={
        {
          "--normal-bg": "#1e1e24",
          "--normal-text": "#f5f4f2",
          "--normal-border": "rgba(255,255,255,0.12)",
          "--border-radius": "999px",
          "--fy-line-strong": "rgba(255,255,255,0.12)",
          "--fy-text-1": "#f5f4f2",
          "--fy-text-3": "#7d7b77",
          "--fy-accent": "var(--accent-fill)",
          "--fy-accent-hover": "var(--accent-fill-hover)",
          "--fy-danger": "#e5484d",
        } as React.CSSProperties
      }
      {...props}
    />
  );
}
