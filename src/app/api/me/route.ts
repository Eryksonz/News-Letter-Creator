import { NextRequest, NextResponse } from "next/server";
import { getServerAuthSession } from "@/lib/auth";
import {
  confirmDoubleOptInForAuthUser,
  getDailyEmailQuotaStatus,
  getSubscriberByAuthUser,
  listDigestRunsForSubscriber,
  listSavedStories,
  toggleSavedStory,
  updateSubscriberById,
  upsertSubscriber,
} from "@/lib/db";
import type { NewsletterProfile, StoryItem, SubscriberStatus } from "@/lib/types";

/**
 * Authenticated subscriber profile & dashboard state (`GET /api/me`).
 */
export async function GET() {
  try {
    const session = await getServerAuthSession();
    if (!session?.user?.email) {
      return NextResponse.json({ authenticated: false, user: null, subscriber: null });
    }

    let subscriber = await getSubscriberByAuthUser(session.user.id, session.user.email);
    if (subscriber && (!subscriber.double_opt_in_confirmed_at || !subscriber.auth_user_id)) {
      subscriber =
        (await confirmDoubleOptInForAuthUser({
          authUserId: session.user.id,
          email: session.user.email,
          name: session.user.name,
        })) || subscriber;
    }

    const runs = subscriber ? await listDigestRunsForSubscriber(subscriber.id, 14) : [];
    const savedStories = subscriber ? await listSavedStories(subscriber.id) : [];
    const quota = await getDailyEmailQuotaStatus();

    return NextResponse.json({
      authenticated: true,
      user: {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
        emailVerified: session.user.emailVerified,
      },
      subscriber,
      runs,
      savedStories,
      quota: {
        remainingForNewsletters: quota.remainingForNewsletters,
        dailyCap: quota.dailyCap,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load account" },
      { status: 500 }
    );
  }
}

/**
 * Update or initialize the logged-in user's newsletter profile & status (`PATCH /api/me`).
 */
export async function PATCH(req: NextRequest) {
  try {
    const session = await getServerAuthSession();
    if (!session?.user?.email) {
      return NextResponse.json({ error: "Sign in required" }, { status: 401 });
    }

    const body = (await req.json()) as {
      profile_json?: NewsletterProfile;
      status?: SubscriberStatus;
    };

    const existing = await getSubscriberByAuthUser(session.user.id, session.user.email);

    if (!existing) {
      if (!body.profile_json) {
        return NextResponse.json({ error: "Missing profile_json" }, { status: 400 });
      }
      const profile: NewsletterProfile = {
        ...body.profile_json,
        user: {
          ...body.profile_json.user,
          email: session.user.email,
          name: body.profile_json.user?.name || session.user.name || "Reader",
        },
      };
      const { subscriber } = await upsertSubscriber(profile, {
        authUserId: session.user.id,
        emailVerified: true,
      });
      return NextResponse.json({ subscriber });
    }

    const nextProfile = body.profile_json
      ? {
          ...body.profile_json,
          user: {
            ...body.profile_json.user,
            // Email is authoritative from the verified Better Auth session
            email: session.user.email,
          },
        }
      : undefined;

    // Disallow setting 'pending' or 'suppressed' directly via dashboard toggle
    const safeStatus =
      body.status && ["active", "paused", "unsubscribed"].includes(body.status)
        ? body.status
        : undefined;

    const updated = await updateSubscriberById(existing.id, {
      profile_json: nextProfile,
      status: safeStatus,
    });
    return NextResponse.json({ subscriber: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update profile" },
      { status: 400 }
    );
  }
}

/**
 * Toggle a saved/bookmarked story in Postgres for the signed-in user (`POST /api/me`).
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getServerAuthSession();
    if (!session?.user?.email) {
      return NextResponse.json({ error: "Sign in required" }, { status: 401 });
    }
    const subscriber = await getSubscriberByAuthUser(session.user.id, session.user.email);
    if (!subscriber) {
      return NextResponse.json({ error: "Save your newsletter profile first" }, { status: 404 });
    }
    const body = (await req.json()) as { action?: string; story?: StoryItem };
    if (body.action === "toggle_bookmark" && body.story?.id) {
      const result = await toggleSavedStory(subscriber.id, body.story);
      return NextResponse.json(result);
    }
    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Action failed" },
      { status: 400 }
    );
  }
}
