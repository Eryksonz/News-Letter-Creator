import { NextRequest, NextResponse } from "next/server";
import { normalizeProfile } from "@/lib/catalog";
import { getGitHubSession } from "@/lib/githubAuth";
import { provisionGitHubRepo } from "@/lib/githubProvision";
import type { NewsletterProfile } from "@/lib/types";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const session = await getGitHubSession();
    if (!session) {
      return NextResponse.json(
        { error: "Please sign in with GitHub first to create your repository." },
        { status: 401 }
      );
    }

    const body = (await req.json()) as {
      profile?: NewsletterProfile;
      repoName?: string;
      isPrivate?: boolean;
      geminiApiKey?: string;
      resendApiKey?: string;
      resendFrom?: string;
      triggerFirstRun?: boolean;
    };

    if (!body.profile) {
      return NextResponse.json({ error: "Missing newsletter profile." }, { status: 400 });
    }

    const profile = normalizeProfile(body.profile);
    if (!profile.user.email || !profile.user.email.includes("@")) {
      return NextResponse.json(
        { error: "A valid recipient email address is required in your profile." },
        { status: 400 }
      );
    }

    const result = await provisionGitHubRepo({
      accessToken: session.accessToken,
      owner: session.login,
      repoName: body.repoName || "my-daily-briefing",
      isPrivate: body.isPrivate !== false,
      profile,
      geminiApiKey: body.geminiApiKey,
      resendApiKey: body.resendApiKey,
      resendFrom: body.resendFrom,
      triggerFirstRun: body.triggerFirstRun !== false,
    });

    return NextResponse.json(result);
  } catch (err) {
    console.error("/api/github/provision error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to provision GitHub repository." },
      { status: 400 }
    );
  }
}
