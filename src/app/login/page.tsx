import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getServerAuthSession } from "@/lib/auth";
import { PasswordlessAuthCard } from "@/components/PasswordlessAuthCard";
import { SiteFooter } from "@/components/SiteFooter";
import { ThemeToggle } from "@/components/ThemeToggle";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Sign In — Briefing Studio",
  description: "Passwordless sign-in to manage your personalized daily newsletter.",
};

export default async function LoginPage() {
  const session = await getServerAuthSession();
  if (session?.user) {
    redirect("/dashboard");
  }

  return (
    <div className="flex min-h-[100dvh] flex-col bg-white text-[#111111] transition-colors dark:bg-[#0A0A0A] dark:text-[#FAFAFA]">
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md dark:bg-[#0A0A0A]/90">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link
            href="/"
            className="shrink-0 whitespace-nowrap text-sm font-semibold tracking-tight text-[#111111] transition-opacity hover:opacity-75 dark:text-[#FAFAFA]"
          >
            Briefing Studio
          </Link>
          <div className="flex shrink-0 items-center gap-1.5">
            <Link
              href="/"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-medium text-[#737373] transition-colors hover:bg-[#F5F5F5] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:bg-[#1C1C1C] dark:hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span>Builder</span>
            </Link>
            <div className="shrink-0">
              <ThemeToggle />
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 py-12 sm:py-16">
        <div className="animate-step-forward space-y-7">
          <div className="space-y-2">
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
              Subscriber portal
            </p>
            <h1 className="font-serif text-3xl font-bold tracking-tight text-[#111111] dark:text-[#FAFAFA] sm:text-4xl">
              Sign in to your briefing.
            </h1>
            <p className="text-sm leading-relaxed text-[#525252] dark:text-[#A3A3A3]">
              Adjust topics, weights, delivery time, or read past editions—no password required.
            </p>
          </div>

          <div className="rounded-2xl border border-[#EBEBEB] bg-white p-5 sm:p-6 dark:border-[#222222] dark:bg-[#111111]">
            <PasswordlessAuthCard mode="login" redirectTo="/dashboard" />
          </div>

          <p className="text-center text-xs text-[#737373] dark:text-[#8E8E8E]">
            New here?{" "}
            <Link
              href="/"
              className="font-medium text-[#111111] underline underline-offset-2 transition-opacity hover:opacity-75 dark:text-[#FAFAFA]"
            >
              Design your free daily briefing
            </Link>
          </p>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
