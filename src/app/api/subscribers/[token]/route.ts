import { NextRequest, NextResponse } from "next/server";
import {
  getSubscriberByToken,
  listDigestRunsForSubscriber,
  updateSubscriberByToken,
} from "@/lib/db";
import type { NewsletterProfile } from "@/lib/types";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const subscriber = await getSubscriberByToken(token);
    if (!subscriber) {
      return NextResponse.json({ error: "Subscriber not found" }, { status: 404 });
    }
    const runs = await listDigestRunsForSubscriber(subscriber.id, 10);
    return NextResponse.json({ subscriber, runs });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch subscriber" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const body = (await req.json()) as {
      status?: "active" | "paused" | "unsubscribed";
      profile_json?: NewsletterProfile;
    };
    const updated = await updateSubscriberByToken(token, body);
    if (!updated) {
      return NextResponse.json({ error: "Subscriber not found" }, { status: 404 });
    }
    return NextResponse.json({ subscriber: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update subscriber" },
      { status: 400 }
    );
  }
}
