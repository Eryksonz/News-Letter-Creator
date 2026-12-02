import { NextResponse } from "next/server";
import { getStorageMode, listActiveSubscribersCount } from "@/lib/db";

export async function GET() {
  try {
    const activeSubscribers = await listActiveSubscribersCount();
    return NextResponse.json({
      ok: true,
      storageMode: getStorageMode(),
      geminiConfigured: Boolean((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim()),
      resendConfigured: Boolean((process.env.RESEND_API_KEY || "").trim()),
      githubDispatchConfigured: Boolean(
        (process.env.GITHUB_TOKEN || "").trim() && (process.env.GITHUB_REPO || "").trim()
      ),
      activeSubscribers,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Health check failed" },
      { status: 500 }
    );
  }
}
