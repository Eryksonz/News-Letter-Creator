import { NextRequest, NextResponse } from "next/server";
import { normalizeProfile } from "@/lib/catalog";
import { getPersonalizedStories } from "@/lib/storyFeed";
import type { NewsletterProfile } from "@/lib/types";

export const maxDuration = 25;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      profile?: Partial<NewsletterProfile>;
      boostedTopics?: string[];
      dismissedIds?: string[];
      refresh?: boolean;
    };

    const profile = normalizeProfile(body.profile || {});
    const feed = await getPersonalizedStories(profile, {
      boostedTopics: Array.isArray(body.boostedTopics) ? body.boostedTopics : undefined,
      dismissedIds: Array.isArray(body.dismissedIds) ? body.dismissedIds : undefined,
      refresh: Boolean(body.refresh),
    });

    return NextResponse.json(feed);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load personalized stories" },
      { status: 500 }
    );
  }
}
