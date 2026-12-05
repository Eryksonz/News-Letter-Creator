import { NextResponse } from "next/server";
import { getGitHubSession, isGitHubOAuthConfigured } from "@/lib/githubAuth";

export const dynamic = "force-dynamic";

export async function GET() {
  const configured = isGitHubOAuthConfigured();
  const session = await getGitHubSession();
  if (!session) {
    return NextResponse.json({
      configured,
      authenticated: false,
      user: null,
    });
  }
  return NextResponse.json({
    configured,
    authenticated: true,
    user: {
      login: session.login,
      name: session.name,
      avatarUrl: session.avatarUrl,
      email: session.email,
    },
  });
}
