import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  HAS_POSTGRES,
  ensureSchema,
  getDbPool,
  recordSoftBounce,
  suppressEmailAddress,
} from "@/lib/db";

interface BrevoWebhookEvent {
  event?: string;
  email?: string;
  "message-id"?: string;
  reason?: string;
  ts_event?: number;
  [key: string]: unknown;
}

function isAuthorizedWebhook(req: NextRequest): boolean {
  const expected = (process.env.BREVO_WEBHOOK_SECRET || "").trim();
  if (!expected) {
    // Require a configured secret in production; allow local testing only when unset
    return process.env.NODE_ENV !== "production";
  }

  const fromQuery = (req.nextUrl.searchParams.get("secret") || "").trim();
  const fromHeader = (req.headers.get("x-brevo-webhook-secret") || "").trim();
  const authHeader = (req.headers.get("authorization") || "").trim();
  const fromBearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";

  const candidate = fromHeader || fromBearer || fromQuery;
  if (!candidate) return false;

  const a = Buffer.from(candidate, "utf-8");
  const b = Buffer.from(expected, "utf-8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function processSingleEvent(ev: BrevoWebhookEvent): Promise<{
  email: string;
  event: string;
  action: string;
}> {
  const eventType = String(ev.event || "").trim().toLowerCase();
  const email = String(ev.email || "").trim().toLowerCase();
  const messageId = String(ev["message-id"] || "").trim();

  if (!email) {
    return { email: "", event: eventType, action: "ignored_no_email" };
  }

  switch (eventType) {
    case "hard_bounce":
      await suppressEmailAddress({
        email,
        reason: "hard_bounce",
        source: "brevo_webhook",
        eventPayload: ev,
      });
      return { email, event: eventType, action: "suppressed_hard_bounce" };

    case "soft_bounce": {
      if (HAS_POSTGRES && messageId) {
        await ensureSchema();
        await getDbPool().query(
          `UPDATE email_send_log
           SET last_error = COALESCE(last_error, '') || ' [soft_bounce]', updated_at = NOW()
           WHERE provider_message_id = $1`,
          [messageId]
        );
      }
      const res = await recordSoftBounce(email, ev, 3);
      return {
        email,
        event: eventType,
        action: res.suppressed
          ? `suppressed_soft_bounce_${res.softBounceCount}`
          : `recorded_soft_bounce_${res.softBounceCount}`,
      };
    }

    case "spam":
    case "complaint":
      await suppressEmailAddress({
        email,
        reason: "spam",
        source: "brevo_webhook",
        eventPayload: ev,
      });
      return { email, event: eventType, action: "suppressed_spam" };

    case "unsubscribed":
      await suppressEmailAddress({
        email,
        reason: "unsubscribed",
        source: "brevo_webhook",
        eventPayload: ev,
      });
      return { email, event: eventType, action: "suppressed_unsubscribed" };

    case "blocked":
      await suppressEmailAddress({
        email,
        reason: "blocked",
        source: "brevo_webhook",
        eventPayload: ev,
      });
      return { email, event: eventType, action: "suppressed_blocked" };

    case "invalid_email":
      await suppressEmailAddress({
        email,
        reason: "invalid_email",
        source: "brevo_webhook",
        eventPayload: ev,
      });
      return { email, event: eventType, action: "suppressed_invalid_email" };

    case "error":
    case "deferred":
      if (HAS_POSTGRES && messageId) {
        await ensureSchema();
        await getDbPool().query(
          `UPDATE email_send_log
           SET last_error = $1, updated_at = NOW()
           WHERE provider_message_id = $2`,
          [`Brevo webhook ${eventType}: ${String(ev.reason || "")}`.slice(0, 500), messageId]
        );
      }
      return { email, event: eventType, action: "logged_delivery_event" };

    default:
      return { email, event: eventType, action: "ignored_event_type" };
  }
}

/**
 * Brevo Transactional Webhook receiver.
 * Configure in Brevo -> Transactional -> Settings -> Webhooks:
 *   URL: https://your-app.vercel.app/api/webhooks/brevo?secret=<BREVO_WEBHOOK_SECRET>
 *   Events: Hard Bounce, Soft Bounce, Spam, Unsubscribed, Blocked, Invalid Email, Error
 */
export async function POST(req: NextRequest) {
  if (!isAuthorizedWebhook(req)) {
    return NextResponse.json({ error: "Unauthorized webhook" }, { status: 401 });
  }

  try {
    const raw = (await req.json()) as BrevoWebhookEvent | BrevoWebhookEvent[];
    const events = Array.isArray(raw) ? raw : [raw];
    const results = [];
    for (const ev of events) {
      results.push(await processSingleEvent(ev));
    }
    return NextResponse.json({ ok: true, processed: results.length, results });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid webhook payload" },
      { status: 400 }
    );
  }
}
