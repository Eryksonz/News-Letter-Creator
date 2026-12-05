import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  GH_STATE_COOKIE,
  getRequestOrigin,
  isGitHubOAuthConfigured,
} from "@/lib/githubAuth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const origin = getRequestOrigin(req);
  if (!isGitHubOAuthConfigured()) {
    return NextResponse.redirect(`${origin}/?githubError=oauth_not_configured`);
  }

  const clientId = process.env.GITHUB_CLIENT_ID!.trim();
  const state = crypto.randomBytes(20).toString("hex");
  const redirectUri = `${origin}/api/auth/github/callback`;

  const authUrl = new URL("https://github.com/login/oauth/authorize");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  // repo + workflow scopes allow creating the repo, pushing .github/workflows/daily_digest.yml,
  // setting repo Actions secrets, and triggering the initial workflow_dispatch run.
  authUrl.searchParams.set("scope", "repo workflow read:user user:email");
  authUrl.searchParams.set("state", state);

  const res = NextResponse.redirect(authUrl.toString());
  res.cookies.set(GH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https://"),
    path: "/",
    maxAge: 600,
  });
  return res;
}
