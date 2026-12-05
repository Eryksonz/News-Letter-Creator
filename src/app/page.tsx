import { Suspense } from "react";
import { NewsletterChat } from "@/components/NewsletterChat";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-white text-sm text-[#64748B] dark:bg-[#0B1120] dark:text-[#94A3B8]">
          Loading Briefing Studio...
        </div>
      }
    >
      <NewsletterChat />
    </Suspense>
  );
}
