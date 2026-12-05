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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4"
      onClick={onClose}
    >
      <div
        className="flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-sm border border-[#CBD5E1] bg-white dark:border-[#334155] dark:bg-[#111827]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-[#1F2937] px-5 py-3.5">
          <div>
            <p className="text-[11px] font-bold tracking-[0.12em] uppercase text-[#1D4ED8] dark:text-[#60A5FA]">
              Email Preview
            </p>
            <h3 className="font-serif text-base font-bold text-[#0F172A] dark:text-white">
              {title || "Your Daily Briefing"}
            </h3>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex rounded-sm border border-[#CBD5E1] dark:border-[#334155] overflow-hidden text-xs">
              <button
                type="button"
                onClick={() => setViewport("desktop")}
                className={`px-3 py-1 font-semibold transition-colors ${
                  viewport === "desktop"
                    ? "bg-[#1E3A8A] text-white dark:bg-[#2563EB]"
                    : "bg-white text-[#475569] hover:text-[#0F172A] dark:bg-[#0B1120] dark:text-[#CBD5E1] dark:hover:text-white"
                }`}
              >
                Desktop
              </button>
              <button
                type="button"
                onClick={() => setViewport("mobile")}
                className={`px-3 py-1 font-semibold border-l border-[#CBD5E1] dark:border-[#334155] transition-colors ${
                  viewport === "mobile"
                    ? "bg-[#1E3A8A] text-white dark:bg-[#2563EB]"
                    : "bg-white text-[#475569] hover:text-[#0F172A] dark:bg-[#0B1120] dark:text-[#CBD5E1] dark:hover:text-white"
                }`}
              >
                Mobile
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-sm p-1.5 text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-white"
              aria-label="Close preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex flex-1 items-start justify-center overflow-auto bg-[#F8FAFC] dark:bg-[#0B1120] p-4">
          {loading ? (
            <div className="flex h-full items-center justify-center text-sm text-[#64748B] dark:text-[#94A3B8]">
              Rendering preview...
            </div>
          ) : (
            <iframe
              title="Newsletter HTML preview"
              srcDoc={html}
              className={`h-full rounded-sm border border-[#E2E8F0] dark:border-[#1F2937] bg-white transition-all ${
                viewport === "mobile" ? "w-[390px]" : "w-full max-w-[700px]"
              }`}
            />
          )}
        </div>
      </div>
    </div>
  );
}
