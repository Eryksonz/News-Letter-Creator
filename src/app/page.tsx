import { Suspense } from "react";
import { NewsletterChat } from "@/components/NewsletterChat";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500 dark:bg-[#0b1120]">
          Loading Briefing Studio...
        </div>
      }
    >
      <NewsletterChat />
    </Suspense>
  );
}
