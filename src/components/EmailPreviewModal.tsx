"use client";

import { useState } from "react";
import { X } from "lucide-react";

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

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex h-[92dvh] sm:h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-[#E5E5E5] bg-white shadow-xl dark:border-[#262626] dark:bg-[#111111]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#E5E5E5] px-4 py-3 dark:border-[#262626] sm:px-5 sm:py-3.5">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
              Email Preview
            </p>
            <h3 className="truncate font-serif text-base font-bold text-[#111111] dark:text-[#FAFAFA]">
              {title || "Your Daily Briefing"}
            </h3>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <div className="hidden overflow-hidden rounded-md border border-[#E5E5E5] text-xs dark:border-[#2E2E2E] sm:flex">
              <button
                type="button"
                onClick={() => setViewport("desktop")}
                className={`px-3 py-1 font-medium transition-colors ${
                  viewport === "desktop"
                    ? "bg-[#111111] text-white dark:bg-[#FAFAFA] dark:text-[#0A0A0A]"
                    : "bg-white text-[#525252] hover:text-[#111111] dark:bg-[#141414] dark:text-[#D4D4D4] dark:hover:text-white"
                }`}
              >
                Desktop
              </button>
              <button
                type="button"
                onClick={() => setViewport("mobile")}
                className={`border-l border-[#E5E5E5] px-3 py-1 font-medium transition-colors dark:border-[#2E2E2E] ${
                  viewport === "mobile"
                    ? "bg-[#111111] text-white dark:bg-[#FAFAFA] dark:text-[#0A0A0A]"
                    : "bg-white text-[#525252] hover:text-[#111111] dark:bg-[#141414] dark:text-[#D4D4D4] dark:hover:text-white"
                }`}
              >
                Mobile
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-[#737373] transition-colors hover:bg-[#F5F5F5] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:bg-[#1F1F1F] dark:hover:text-white"
              aria-label="Close preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex flex-1 items-start justify-center overflow-auto bg-[#F5F5F5] p-2 dark:bg-[#0A0A0A] sm:p-4">
          {loading ? (
            <div className="flex h-full items-center justify-center text-sm text-[#737373] dark:text-[#A3A3A3]">
              Rendering preview...
            </div>
          ) : (
            <iframe
              title="Newsletter HTML preview"
              srcDoc={html}
              className={`h-full rounded-md border border-[#E5E5E5] bg-white transition-all dark:border-[#262626] ${
                viewport === "mobile" ? "w-full sm:w-[390px]" : "w-full max-w-[700px]"
              }`}
            />
          )}
        </div>
      </div>
    </div>
  );
}
