import { Suspense } from "react";
import type { Metadata } from "next";
import { NewsletterDashboard } from "@/components/dashboard/NewsletterDashboard";

export const metadata: Metadata = {
  title: "Newsletter Dashboard — Briefing Studio",
  description:
    "Manage topic weightings, fine-tune interests, read your newsletter in web or email format, and discover more personalized stories.",
};

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-white text-sm text-[#737373] dark:bg-[#0A0A0A] dark:text-[#A3A3A3]">
          Loading Newsletter Dashboard...
        </div>
      }
    >
      <NewsletterDashboard />
    </Suspense>
  );
}
