import { NextRequest, NextResponse } from "next/server";
import { normalizeProfile } from "@/lib/catalog";
import { renderPreviewNewsletterHtml } from "@/lib/emailTemplates";
import type { NewsletterProfile } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { profile?: Partial<NewsletterProfile> };
    const profile = normalizeProfile(body.profile || {});
    const html = renderPreviewNewsletterHtml(profile);
    return NextResponse.json({ html, profile });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Preview render failed" },
      { status: 400 }
    );
  }
}
