import { NextRequest, NextResponse } from "next/server";
import { runChatTurn } from "@/lib/chatAgent";
import { createDefaultProfile } from "@/lib/catalog";
import type { ChatMessage, NewsletterProfile } from "@/lib/types";

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      messages?: ChatMessage[];
      profile?: NewsletterProfile;
      focusMode?: "custom_topic";
    };
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const profile = body.profile || createDefaultProfile();

    const result = await runChatTurn(messages, profile, body.focusMode);
    return NextResponse.json(result);
  } catch (err) {
    console.error("/api/chat error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to process chat turn" },
      { status: 500 }
    );
  }
}
