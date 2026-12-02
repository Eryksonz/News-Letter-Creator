import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { GH_STATE_COOKIE, isGitHubOAuthConfigured } from "@/lib/githubAuth";

function getOrigin(req: NextRequest): string {
  const configured = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  const proto = req.headers.get("x-forwarded-proto") || "http";
  const host = req.headers.get("host") || "localhost:3000";
  return `${proto}://${host}`;
}

export async function GET(req: NextRequest) {
  const origin = getOrigin(req);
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
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });
  return res;
}
