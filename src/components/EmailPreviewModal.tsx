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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-sm border border-[#D4D4D4] bg-white dark:border-[#333333] dark:bg-[#141414]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E5E5E5] dark:border-[#262626] px-5 py-3.5">
          <div>
            <p className="text-[11px] font-bold tracking-[0.12em] uppercase text-[#737373] dark:text-[#A3A3A3]">
              Email Preview
            </p>
            <h3 className="font-serif text-base font-bold text-[#111111] dark:text-[#FAFAFA]">
              {title || "Your Daily Briefing"}
            </h3>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex rounded-sm border border-[#D4D4D4] dark:border-[#404040] overflow-hidden text-xs">
              <button
                type="button"
                onClick={() => setViewport("desktop")}
                className={`px-3 py-1 font-semibold transition-colors ${
                  viewport === "desktop"
                    ? "bg-[#111111] text-white dark:bg-[#FAFAFA] dark:text-[#0A0A0A]"
                    : "bg-white text-[#525252] hover:text-[#111111] dark:bg-[#0A0A0A] dark:text-[#D4D4D4] dark:hover:text-white"
                }`}
              >
                Desktop
              </button>
              <button
                type="button"
                onClick={() => setViewport("mobile")}
                className={`px-3 py-1 font-semibold border-l border-[#D4D4D4] dark:border-[#404040] transition-colors ${
                  viewport === "mobile"
                    ? "bg-[#111111] text-white dark:bg-[#FAFAFA] dark:text-[#0A0A0A]"
                    : "bg-white text-[#525252] hover:text-[#111111] dark:bg-[#0A0A0A] dark:text-[#D4D4D4] dark:hover:text-white"
                }`}
              >
                Mobile
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-sm p-1.5 text-[#737373] hover:bg-[#F5F5F5] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:bg-[#1F1F1F] dark:hover:text-white"
              aria-label="Close preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex flex-1 items-start justify-center overflow-auto bg-[#F5F5F5] dark:bg-[#0A0A0A] p-4">
          {loading ? (
            <div className="flex h-full items-center justify-center text-sm text-[#737373] dark:text-[#A3A3A3]">
              Rendering preview...
            </div>
          ) : (
            <iframe
              title="Newsletter HTML preview"
              srcDoc={html}
              className={`h-full rounded-sm border border-[#E5E5E5] dark:border-[#262626] bg-white transition-all ${
                viewport === "mobile" ? "w-[390px]" : "w-full max-w-[700px]"
              }`}
            />
          )}
        </div>
      </div>
    </div>
  );
}
