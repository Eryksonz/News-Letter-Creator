import { NextResponse } from "next/server";
import { getDailyEmailQuotaStatus, getStorageMode, listActiveSubscribersCount } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const activeSubscribers = await listActiveSubscribersCount();
    const quota = await getDailyEmailQuotaStatus();
    return NextResponse.json({
      ok: true,
      storageMode: getStorageMode(),
      betterAuthConfigured: Boolean((process.env.BETTER_AUTH_SECRET || "").trim()),
      brevoConfigured: Boolean((process.env.BREVO_API_KEY || "").trim()),
      geminiConfigured: Boolean((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim()),
      cronConfigured: Boolean((process.env.CRON_SECRET || "").trim()),
      githubDispatchConfigured: Boolean(
        (process.env.GITHUB_TOKEN || "").trim() && (process.env.GITHUB_REPO || "").trim()
      ),
      activeSubscribers,
      dailyEmailQuota: {
        sentToday: quota.totalSent,
        remainingForNewsletters: quota.remainingForNewsletters,
        dailyCap: quota.dailyCap,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Health check failed" },
      { status: 500 }
    );
  }
}
