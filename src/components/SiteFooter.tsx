export function SiteFooter() {
  return (
    <footer className="bg-white dark:bg-[#0A0A0A]">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-2 gap-y-1 px-5 py-5 text-center text-[11px] text-[#A3A3A3] dark:text-[#525252]">
        <span className="whitespace-nowrap">Briefing Studio</span>
        <span aria-hidden="true">·</span>
        <span className="whitespace-nowrap">Personalized daily briefings</span>
        <span aria-hidden="true">·</span>
        <span className="whitespace-nowrap">Passwordless sign-in</span>
        <span aria-hidden="true">·</span>
        <span className="whitespace-nowrap">One-click unsubscribe</span>
      </div>
    </footer>
  );
}
