import { NextRequest, NextResponse } from "next/server";
import {
  GH_SESSION_COOKIE,
  GH_STATE_COOKIE,
  getRequestOrigin,
  isGitHubOAuthConfigured,
  sealSession,
} from "@/lib/githubAuth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const origin = getRequestOrigin(req);
  if (!isGitHubOAuthConfigured()) {
    return NextResponse.redirect(`${origin}/?githubError=oauth_not_configured`);
  }

  const ghErr = req.nextUrl.searchParams.get("error");
  if (ghErr) {
    return NextResponse.redirect(`${origin}/?githubError=${encodeURIComponent(ghErr)}`);
  }

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const expectedState = req.cookies.get(GH_STATE_COOKIE)?.value;

  if (!code || !state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(`${origin}/?githubError=invalid_oauth_state`);
  }

  try {
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: process.env.GITHUB_CLIENT_ID!.trim(),
        client_secret: process.env.GITHUB_CLIENT_SECRET!.trim(),
        code,
        redirect_uri: `${origin}/api/auth/github/callback`,
      }),
    });

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenJson.access_token) {
      console.error("GitHub OAuth token exchange failed:", tokenJson.error, tokenJson.error_description);
      return NextResponse.redirect(
        `${origin}/?githubError=${encodeURIComponent(tokenJson.error || "token_exchange_failed")}`
      );
    }

    const accessToken = tokenJson.access_token;
    const userRes = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (!userRes.ok) {
      return NextResponse.redirect(`${origin}/?githubError=user_fetch_failed`);
    }
    const ghUser = (await userRes.json()) as {
      login: string;
      name?: string | null;
      avatar_url?: string;
      email?: string | null;
    };

    let primaryEmail = ghUser.email || null;
    if (!primaryEmail) {
      try {
        const emailRes = await fetch("https://api.github.com/user/emails", {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: "application/vnd.github+json",
          },
        });
        if (emailRes.ok) {
          const emails = (await emailRes.json()) as {
            email: string;
            primary: boolean;
            verified: boolean;
          }[];
          const pri = emails.find((e) => e.primary && e.verified) || emails[0];
          primaryEmail = pri?.email || null;
        }
      } catch {
        // optional
      }
    }

    const sealed = sealSession({
      accessToken,
      login: ghUser.login,
      name: ghUser.name || ghUser.login,
      avatarUrl: ghUser.avatar_url || "",
      email: primaryEmail,
    });

    const res = NextResponse.redirect(`${origin}/?githubConnected=1`);
    res.cookies.delete(GH_STATE_COOKIE);
    res.cookies.set(GH_SESSION_COOKIE, sealed, {
      httpOnly: true,
      sameSite: "lax",
      secure: origin.startsWith("https://"),
      path: "/",
      maxAge: 60 * 60 * 2,
    });
    return res;
  } catch (err) {
    console.error("GitHub OAuth callback error:", err);
    return NextResponse.redirect(`${origin}/?githubError=callback_exception`);
  }
}
