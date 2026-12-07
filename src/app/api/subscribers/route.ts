import { NextRequest, NextResponse } from "next/server";
import { getServerAuthSession } from "@/lib/auth";
import { isEmailSuppressed, upsertSubscriber } from "@/lib/db";
import type { NewsletterProfile } from "@/lib/types";

/**
 * Save a subscriber's preferences.
 * - If the caller already has a verified Better Auth session for this exact email,
 *   marks double opt-in confirmed immediately (`status = 'active'`).
 * - Otherwise saves with `status = 'pending'` and `double_opt_in_confirmed_at = NULL`.
 *   NO newsletter is ever sent until the user confirms via Better Auth Email OTP or Magic Link.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      profile?: NewsletterProfile;
    };
    if (!body.profile) {
      return NextResponse.json({ error: "Missing profile payload" }, { status: 400 });
    }

    const email = (body.profile.user?.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return NextResponse.json({ error: "A valid email address is required." }, { status: 400 });
    }

    if (await isEmailSuppressed(email)) {
      return NextResponse.json(
        {
          error:
            "This email address previously bounced or was marked as spam and cannot be subscribed.",
        },
        { status: 400 }
      );
    }

    const session = await getServerAuthSession();
    const sessionMatchesEmail =
      Boolean(session?.user?.email) &&
      session!.user.email.trim().toLowerCase() === email;

    const { subscriber, isNew } = await upsertSubscriber(body.profile, {
      authUserId: sessionMatchesEmail ? session!.user.id : null,
      emailVerified: sessionMatchesEmail,
    });

    return NextResponse.json({
      subscriberId: subscriber.id,
      status: subscriber.status,
      isNew,
      confirmedImmediately: Boolean(subscriber.double_opt_in_confirmed_at),
      requiresEmailConfirmation: !subscriber.double_opt_in_confirmed_at,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save subscriber" },
      { status: 400 }
    );
  }
}

/**
 * Security: Unauthenticated email -> manage_token lookup is intentionally disabled.
 * Returning users authenticate via Better Auth passwordless Email OTP / Magic Link at /login.
 */
export async function GET() {
  return NextResponse.json(
    { error: "Sign in at /login using your email code or magic link to access your subscription." },
    { status: 401 }
  );
}
