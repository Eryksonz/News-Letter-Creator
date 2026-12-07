"use client";

import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { applyPreviewTheme, useSiteTheme } from "@/lib/emailPreviewTheme";

interface EmailPreviewModalProps {
  open: boolean;
  html: string;
  loading: boolean;
  title: string;
  onClose: () => void;
}

export function EmailPreviewModal({
  open,
  html,
  loading,
  title,
  onClose,
}: EmailPreviewModalProps) {
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const siteTheme = useSiteTheme();
  const themedHtml = useMemo(
    () => applyPreviewTheme(html, siteTheme),
    [html, siteTheme]
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-2 sm:p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="animate-modal-in flex h-[92dvh] sm:h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#E5E5E5] bg-white shadow-2xl dark:border-[#262626] dark:bg-[#111111]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#EFEFEF] px-4 py-3 dark:border-[#222222] sm:px-5">
          <h3 className="truncate font-serif text-base font-bold text-[#111111] dark:text-[#FAFAFA]">
            {title || "Daily Briefing"}
          </h3>

          <div className="flex shrink-0 items-center gap-2">
            <div className="hidden items-center gap-1 sm:flex">
              <button
                type="button"
                onClick={() => setViewport("desktop")}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  viewport === "desktop"
                    ? "bg-[#E5E5E5] text-[#111111] dark:bg-white dark:text-[#0A0A0A]"
                    : "text-[#737373] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
                }`}
              >
                Desktop
              </button>
              <button
                type="button"
                onClick={() => setViewport("mobile")}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  viewport === "mobile"
                    ? "bg-[#E5E5E5] text-[#111111] dark:bg-white dark:text-[#0A0A0A]"
                    : "text-[#737373] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
                }`}
              >
                Mobile
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-1.5 text-[#737373] transition-all hover:bg-[#F5F5F5] hover:text-[#111111] active:scale-95 dark:text-[#A3A3A3] dark:hover:bg-[#1F1F1F] dark:hover:text-white"
              aria-label="Close preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-1 items-start justify-center overflow-auto bg-[#FAFAFA] p-2 dark:bg-[#0A0A0A] sm:p-4">
          {loading ? (
            <div className="flex h-full items-center justify-center gap-1.5">
              <span className="animate-typing-dot h-1.5 w-1.5 rounded-full bg-[#737373]" />
              <span
                className="animate-typing-dot h-1.5 w-1.5 rounded-full bg-[#737373]"
                style={{ animationDelay: "150ms" }}
              />
              <span
                className="animate-typing-dot h-1.5 w-1.5 rounded-full bg-[#737373]"
                style={{ animationDelay: "300ms" }}
              />
            </div>
          ) : (
            <iframe
              title="Newsletter HTML preview"
              srcDoc={themedHtml}
              className={`h-full rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] transition-all duration-200 dark:border-[#262626] dark:bg-[#0A0A0A] ${
                viewport === "mobile" ? "w-full sm:w-[390px]" : "w-full max-w-[700px]"
              }`}
            />
          )}
        </div>
      </div>
    </div>
  );
}
