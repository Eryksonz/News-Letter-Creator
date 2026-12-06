import { NextRequest, NextResponse } from "next/server";
import { normalizeProfile } from "@/lib/catalog";
import { renderPreviewNewsletterHtml } from "@/lib/emailTemplates";
import type { NewsletterProfile, StoryItem } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      profile?: Partial<NewsletterProfile>;
      manageUrl?: string;
      editionStories?: StoryItem[];
      miscStories?: StoryItem[];
      moreStories?: StoryItem[];
    };
    const profile = normalizeProfile(body.profile || {});
    const html = renderPreviewNewsletterHtml(profile, body.manageUrl, {
      editionStories: body.editionStories,
      miscStories: body.miscStories,
      moreStories: body.moreStories,
    });
    return NextResponse.json({ html, profile });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Preview render failed" },
      { status: 400 }
    );
  }
}
