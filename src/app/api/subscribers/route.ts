import { NextRequest, NextResponse } from "next/server";
import { getSubscriberByEmail, upsertSubscriber } from "@/lib/db";
import { renderWelcomeEmailHtml } from "@/lib/emailTemplates";
import { sendEmailViaResend } from "@/lib/resend";
import type { NewsletterProfile } from "@/lib/types";

function getBaseUrl(req: NextRequest): string {
  const configured = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  const proto = req.headers.get("x-forwarded-proto") || "http";
  const host = req.headers.get("host") || "localhost:3000";
  return `${proto}://${host}`;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      profile?: NewsletterProfile;
      sendWelcome?: boolean;
    };
    if (!body.profile) {
      return NextResponse.json({ error: "Missing profile payload" }, { status: 400 });
    }

    const { subscriber, isNew } = await upsertSubscriber(body.profile);
    const manageUrl = `${getBaseUrl(req)}/manage/${subscriber.manage_token}`;

    let emailResult: { status: string; id?: string; message?: string } = { status: "skipped" };
    if (body.sendWelcome !== false) {
      const html = renderWelcomeEmailHtml(subscriber.profile_json, manageUrl);
      emailResult = await sendEmailViaResend({
        to: subscriber.email,
        subject: `Welcome to ${subscriber.newsletter_title} — Your Briefing Is Live`,
        html,
      });
    }

    return NextResponse.json({
      subscriber,
      isNew,
      manageUrl,
      emailResult,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save subscriber" },
      { status: 400 }
    );
  }
}

export async function GET(req: NextRequest) {
  try {
    const email = (req.nextUrl.searchParams.get("email") || "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return NextResponse.json({ error: "Valid email query param required" }, { status: 400 });
    }
    const sub = await getSubscriberByEmail(email);
    if (!sub) {
      return NextResponse.json({ found: false }, { status: 404 });
    }
    const manageUrl = `${getBaseUrl(req)}/manage/${sub.manage_token}`;
    return NextResponse.json({
      found: true,
      manageUrl,
      manageToken: sub.manage_token,
      status: sub.status,
      newsletter_title: sub.newsletter_title,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Lookup failed" },
      { status: 500 }
    );
  }
}
