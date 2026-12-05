import { Suspense } from "react";
import { OnboardingWizard } from "@/components/OnboardingWizard";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-white text-sm text-[#737373] dark:bg-[#0A0A0A] dark:text-[#A3A3A3]">
          Loading Briefing Studio...
        </div>
      }
    >
      <OnboardingWizard />
    </Suspense>
  );
}
