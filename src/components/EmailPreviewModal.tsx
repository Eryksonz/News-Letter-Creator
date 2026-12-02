"use client";

import { useState } from "react";
import { Monitor, Smartphone, X } from "lucide-react";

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <p className="text-[11px] font-bold tracking-widest text-blue-700 uppercase dark:text-blue-400">
              Live Email Preview
            </p>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {title || "Your Daily Briefing"}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setViewport("desktop")}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  viewport === "desktop"
                    ? "bg-blue-900 text-white dark:bg-blue-600"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
                Desktop
              </button>
              <button
                type="button"
                onClick={() => setViewport("mobile")}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  viewport === "mobile"
                    ? "bg-blue-900 text-white dark:bg-blue-600"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                Mobile
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              aria-label="Close preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex flex-1 items-start justify-center overflow-auto bg-slate-100 p-4 dark:bg-slate-950">
          {loading ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-500">
              Rendering your tailored newsletter preview...
            </div>
          ) : (
            <iframe
              title="Newsletter HTML preview"
              srcDoc={html}
              className={`h-full rounded-xl border border-slate-200 bg-white shadow-sm transition-all dark:border-slate-800 ${
                viewport === "mobile" ? "w-[390px]" : "w-full max-w-[700px]"
              }`}
            />
          )}
        </div>
      </div>
    </div>
  );
}
