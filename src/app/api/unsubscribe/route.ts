import { NextRequest, NextResponse } from "next/server";
import { suppressEmailAddress } from "@/lib/db";
import { verifyUnsubscribeToken } from "@/lib/unsubscribe";

function htmlPage(title: string, body: string): NextResponse {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} — Briefing Studio</title>
</head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#fafafa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111111;padding:24px;">
  <div style="max-width:440px;width:100%;background:#ffffff;border:1px solid #e5e5e5;padding:32px;">
    <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#737373;margin-bottom:8px;">Briefing Studio</div>
    <h1 style="font-size:22px;font-weight:700;margin:0 0 12px 0;">${title}</h1>
    <p style="font-size:14px;line-height:1.6;color:#404040;margin:0 0 24px 0;">${body}</p>
    <a href="/login" style="display:inline-block;background:#111111;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;padding:10px 20px;border-radius:999px;">Sign in to Dashboard</a>
  </div>
</body>
</html>`;
  return new NextResponse(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

/**
 * RFC 8058 One-Click Unsubscribe (POST):
 * Mail clients (Gmail, Yahoo, Apple Mail) send a POST with body
 * `List-Unsubscribe=One-Click` directly to this URL with zero user interaction.
 */
export async function POST(req: NextRequest) {
  const token = (req.nextUrl.searchParams.get("token") || "").trim();
  const payload = verifyUnsubscribeToken(token);
  if (!payload) {
    return NextResponse.json({ error: "Invalid unsubscribe token" }, { status: 400 });
  }

  await suppressEmailAddress({
    email: payload.email,
    reason: "unsubscribed",
    source: "one_click_unsubscribe",
    eventPayload: { method: "POST", rfc8058: true, subId: payload.subId },
  });

  return NextResponse.json({ ok: true, unsubscribed: true });
}

/**
 * Human one-click footer link (GET):
 * Immediately unsubscribes and suppresses the email, returning a clean confirmation page.
 */
export async function GET(req: NextRequest) {
  const token = (req.nextUrl.searchParams.get("token") || "").trim();
  const payload = verifyUnsubscribeToken(token);
  if (!payload) {
    return htmlPage(
      "Invalid unsubscribe link",
      "This unsubscribe link is invalid or malformed. You can manage your subscription anytime by signing in to your dashboard."
    );
  }

  await suppressEmailAddress({
    email: payload.email,
    reason: "unsubscribed",
    source: "one_click_unsubscribe",
    eventPayload: { method: "GET", subId: payload.subId },
  });

  return htmlPage(
    "You're unsubscribed",
    `We've removed <strong>${payload.email.replaceAll("<", "&lt;")}</strong> from all daily newsletter deliveries immediately. You can sign back in anytime if you ever want to resume.`
  );
}
