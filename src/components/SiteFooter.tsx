export function SiteFooter() {
  return (
    <footer className="border-t border-[#E5E5E5] bg-[#FAFAFA] text-[#525252] dark:border-[#262626] dark:bg-[#141414] dark:text-[#A3A3A3]">
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="font-serif text-base font-bold uppercase tracking-[0.16em] text-[#111111] dark:text-[#FAFAFA]">
            BRIEFING STUDIO
          </span>
          <span className="text-xs text-[#737373] dark:text-[#A3A3A3]">
            Self-hosted on your own GitHub Actions · Zero stored API keys
          </span>
        </div>

        <div className="pt-3 border-t border-[#E5E5E5] dark:border-[#262626] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-[#737373] dark:text-[#A3A3A3]">
          <span>
            Each generated repository runs privately under your own GitHub account using your free Gemini and Resend tiers.
          </span>
          <span className="shrink-0">&copy; {new Date().getFullYear()} Briefing Studio</span>
        </div>
      </div>
    </footer>
  );
}
