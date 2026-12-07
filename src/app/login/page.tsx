import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerAuthSession } from "@/lib/auth";
import { PasswordlessAuthCard } from "@/components/PasswordlessAuthCard";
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
    <div className="flex min-h-[100dvh] flex-col bg-white text-[#111111] dark:bg-[#0A0A0A] dark:text-[#FAFAFA]">
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md dark:bg-[#0A0A0A]/90">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-5">
          <Link
            href="/"
            className="text-sm font-semibold tracking-tight text-[#111111] transition-opacity hover:opacity-75 dark:text-[#FAFAFA]"
          >
            Briefing Studio
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="rounded-full px-3 py-1.5 text-xs font-medium text-[#737373] transition-colors hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
            >
              Build a briefing
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 py-12">
        <div className="space-y-6">
          <div className="space-y-2">
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#737373] dark:text-[#A3A3A3]">
              Subscriber Portal
            </p>
            <h1 className="font-serif text-3xl font-bold tracking-tight text-[#111111] dark:text-[#FAFAFA]">
              Sign in to your briefing.
            </h1>
            <p className="text-sm text-[#525252] dark:text-[#A3A3A3]">
              Adjust topics, weights, delivery time, or read past editions—no password required.
            </p>
          </div>

          <PasswordlessAuthCard mode="login" redirectTo="/dashboard" />
        </div>
      </main>
    </div>
  );
}
