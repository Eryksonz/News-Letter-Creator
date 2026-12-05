import { BrandCrest } from "./BrandCrest";

export function SiteFooter() {
  return (
    <footer className="border-t border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#94A3B8]">
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2.5">
            <BrandCrest width={28} height={20} />
            <span className="font-serif text-base font-bold uppercase tracking-[0.14em] text-[#1E3A8A] dark:text-[#93C5FD]">
              BRIEFING STUDIO
            </span>
          </div>
          <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            Self-hosted on your own GitHub Actions · Zero stored API keys
          </span>
        </div>

        <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#1F2937] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
          <span>
            Each generated repository runs privately under your own GitHub account using your free Gemini and Resend tiers.
          </span>
          <span className="shrink-0">&copy; {new Date().getFullYear()} Briefing Studio</span>
        </div>
      </div>
    </footer>
  );
}
