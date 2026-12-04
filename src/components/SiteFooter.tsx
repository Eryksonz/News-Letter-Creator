import { BrandCrest } from "./BrandCrest";

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-[#DBEAFE] bg-[#F8FAFC] text-[#475569]">
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2.5">
            <BrandCrest width={28} height={20} />
            <span className="font-serif text-base font-bold uppercase tracking-[0.14em] text-[#1E3A8A]">
              BRIEFING STUDIO
            </span>
          </div>
          <span className="text-xs text-[#64748B]">
            Self-hosted on your own GitHub Actions · Zero stored API keys
          </span>
        </div>

        <div className="pt-3 border-t border-[#E2E8F0] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-[#64748B]">
          <span>
            Each generated repository runs privately under your own GitHub account using your free Gemini and Resend tiers.
          </span>
          <span className="shrink-0">&copy; {new Date().getFullYear()} Briefing Studio</span>
        </div>
      </div>
    </footer>
  );
}
