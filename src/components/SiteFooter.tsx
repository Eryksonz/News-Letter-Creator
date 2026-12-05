export function SiteFooter() {
  return (
    <footer className="border-t border-[#E5E5E5] bg-[#FAFAFA] text-[#737373] dark:border-[#262626] dark:bg-[#0F0F0F] dark:text-[#A3A3A3]">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-5 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
          <span className="font-semibold tracking-tight text-[#111111] dark:text-[#FAFAFA]">
            Briefing Studio
          </span>
          <span className="hidden text-[#D4D4D4] dark:text-[#404040] sm:inline">·</span>
          <span>Runs privately on your own GitHub Actions. API keys are never stored.</span>
        </div>
        <span className="shrink-0 text-[#737373] dark:text-[#737373]">
          &copy; {new Date().getFullYear()} Briefing Studio
        </span>
      </div>
    </footer>
  );
}
