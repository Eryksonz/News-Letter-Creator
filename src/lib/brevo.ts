import crypto from "crypto";
import {
  claimSendLogEntry,
  finalizeSendLogEntry,
  isEmailSuppressed,
  releaseDailyEmailSlot,
  reserveDailyEmailSlot,
} from "./db";
import type { EmailType } from "./types";

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";

export interface BrevoSender {
  name: string;
  email: string;
}

export interface BrevoAttachment {
  name: string;
  content: string; // base64
}

export interface SendBrevoParams {
  to: string;
  toName?: string;
  subject: string;
  html: string;
  text?: string;
  emailType: EmailType;
  subscriberId?: string | null;
  editionDate?: string | null;
  idempotencyKey?: string;
  unsubscribeUrl?: string | null;
  attachments?: BrevoAttachment[];
  tags?: string[];
}

export interface SendBrevoResult {
  status: "sent" | "already_sent" | "deferred_cap" | "suppressed" | "skipped" | "failed";
  messageId?: string | null;
  message?: string;
}

function parseFromHeader(raw: string, fallbackName: string, fallbackEmail: string): BrevoSender {
  const clean = (raw || "").trim();
  const match = clean.match(/^(.+?)\s*<([^<>]+)>$/);
  if (match) {
    return {
      name: match[1].trim().replace(/^["']|["']$/g, "") || fallbackName,
      email: match[2].trim(),
    };
  }
  if (clean.includes("@")) {
    return { name: fallbackName, email: clean };
  }
  return { name: fallbackName, email: fallbackEmail };
}

function getSenderForType(emailType: EmailType): BrevoSender {
  const isAuth =
    emailType === "auth_otp" ||
    emailType === "auth_magic_link" ||
    emailType === "double_opt_in";

  if (isAuth) {
    return parseFromHeader(
      process.env.BREVO_AUTH_FROM || "Briefing Studio <no-reply@auth.example.com>",
      "Briefing Studio",
      "no-reply@auth.example.com"
    );
  }
  return parseFromHeader(
    process.env.BREVO_NEWS_FROM || "Daily Briefing <briefing@news.example.com>",
    "Daily Briefing",
    "briefing@news.example.com"
  );
}

function getReplyToForType(emailType: EmailType): BrevoSender | undefined {
  const isAuth =
    emailType === "auth_otp" ||
    emailType === "auth_magic_link" ||
    emailType === "double_opt_in";
  const raw = isAuth
    ? process.env.BREVO_AUTH_REPLY_TO || ""
    : process.env.BREVO_NEWS_REPLY_TO || "";
  if (!raw.trim()) return undefined;
  return parseFromHeader(raw, "Briefing Studio", raw.trim());
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Send a transactional email via Brevo's `/v3/smtp/email` API with:
 *   - Separate subdomains for auth (`BREVO_AUTH_FROM`) vs newsletters (`BREVO_NEWS_FROM`)
 *   - Suppression list enforcement (bounces, spam complaints, unsubscribes)
 *   - Atomic daily cap tracking (reserves slots for auth OTP/magic-link emails!)
 *   - Idempotency key deduplication via `email_send_log`
 *   - Exponential backoff retries on transient 429/5xx/network errors
 *   - RFC 8058 `List-Unsubscribe` + `List-Unsubscribe-Post` headers on newsletters
 */
export async function sendTransactionalEmail(
  params: SendBrevoParams
): Promise<SendBrevoResult> {
  const recipient = params.to.trim().toLowerCase();
  if (!recipient || !recipient.includes("@")) {
    return { status: "failed", message: "Invalid recipient email address." };
  }

  const isAuth =
    params.emailType === "auth_otp" ||
    params.emailType === "auth_magic_link" ||
    params.emailType === "double_opt_in";
  const quotaCategory: "auth" | "newsletter" | "other" = isAuth
    ? "auth"
    : params.emailType === "newsletter"
      ? "newsletter"
      : "other";

  const idempotencyKey =
    params.idempotencyKey ||
    `${params.emailType}:${recipient}:${Date.now()}:${crypto.randomBytes(6).toString("hex")}`;

  // 1. Suppression check:
  //    - Newsletters/samples/welcome are ALWAYS blocked for suppressed addresses.
  //    - Auth emails are still blocked if hard-bounced / invalid / spam-complained.
  const suppressed = await isEmailSuppressed(recipient);
  if (suppressed && !isAuth) {
    const claim = await claimSendLogEntry({
      subscriberId: params.subscriberId,
      email: recipient,
      emailType: params.emailType,
      editionDate: params.editionDate,
      idempotencyKey,
    });
    if (!claim.alreadySent) {
      await finalizeSendLogEntry({
        logId: claim.logId,
        status: "suppressed",
        error: "Recipient is on email_suppressions list",
      });
    }
    return { status: "suppressed", message: "Recipient address is suppressed." };
  }

  // 2. Claim idempotency key so the same subscriber never gets duplicate sends for the same day
  const claim = await claimSendLogEntry({
    subscriberId: params.subscriberId,
    email: recipient,
    emailType: params.emailType,
    editionDate: params.editionDate,
    idempotencyKey,
  });
  if (claim.alreadySent) {
    return {
      status: "already_sent",
      messageId: claim.existingMessageId || null,
      message: "Already sent for this idempotency key.",
    };
  }

  // 3. Check Brevo API key (in local dev without key, log clearly instead of crashing)
  const apiKey = (process.env.BREVO_API_KEY || "").trim();
  if (!apiKey) {
    await finalizeSendLogEntry({
      logId: claim.logId,
      status: "failed",
      error: "BREVO_API_KEY is not configured",
    });
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[BREVO DEV FALLBACK] BREVO_API_KEY unset. Would send ${params.emailType} to ${recipient}: "${params.subject}"`
      );
      if (params.text) {
        console.warn(`[BREVO DEV BODY]\n${params.text}`);
      }
      return {
        status: "skipped",
        message: "BREVO_API_KEY not configured (logged email to server console in dev).",
      };
    }
    return { status: "failed", message: "Email delivery service is not configured." };
  }

  // 4. Enforce daily Brevo free-tier cap atomically (protects auth login email reserve!)
  const slot = await reserveDailyEmailSlot(quotaCategory);
  if (!slot.allowed) {
    const msg = isAuth
      ? `Daily Brevo send cap reached (${slot.status.totalSent}/${slot.status.dailyCap}). Please try again later.`
      : `Newsletter cap reached (${slot.status.newsletterSent} sent; ${slot.status.authReserve} reserved for logins). Deferred gracefully.`;
    await finalizeSendLogEntry({
      logId: claim.logId,
      status: "deferred_cap",
      error: msg,
    });
    return { status: "deferred_cap", message: msg };
  }

  const sender = getSenderForType(params.emailType);
  const replyTo = getReplyToForType(params.emailType);
  const headers: Record<string, string> = {
    "X-Idempotency-Key": idempotencyKey,
  };
  if (params.unsubscribeUrl) {
    headers["List-Unsubscribe"] = `<${params.unsubscribeUrl}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }

  const payload: Record<string, unknown> = {
    sender,
    to: [{ email: recipient, ...(params.toName ? { name: params.toName } : {}) }],
    subject: params.subject,
    htmlContent: params.html,
    ...(params.text ? { textContent: params.text } : {}),
    ...(replyTo ? { replyTo } : {}),
    headers,
    tags: params.tags || [params.emailType],
  };

  if (params.attachments && params.attachments.length > 0) {
    payload.attachment = params.attachments;
  }

  // 5. Send with exponential backoff + jitter on transient 429 / 5xx / network errors
  const maxAttempts = 3;
  let lastError = "Unknown Brevo error";

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);
      const res = await fetch(BREVO_API_URL, {
        method: "POST",
        headers: {
          "api-key": apiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const textBody = await res.text();
      let jsonBody: { messageId?: string; message?: string; code?: string } = {};
      try {
        jsonBody = JSON.parse(textBody);
      } catch {
        // non-JSON response
      }

      if (res.ok) {
        const messageId = jsonBody.messageId || null;
        await finalizeSendLogEntry({
          logId: claim.logId,
          status: "sent",
          providerMessageId: messageId,
        });
        return { status: "sent", messageId };
      }

      lastError = `HTTP ${res.status}: ${jsonBody.message || textBody.slice(0, 300)}`;
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt === maxAttempts) {
        // Release reserved daily counter if Brevo rejected with a 4xx before queuing
        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          await releaseDailyEmailSlot(quotaCategory);
        }
        await finalizeSendLogEntry({
          logId: claim.logId,
          status: "failed",
          error: lastError,
        });
        return { status: "failed", message: lastError };
      }

      const retryAfterSec = Number(res.headers.get("retry-after") || "0");
      const backoffMs =
        retryAfterSec > 0 && retryAfterSec <= 15
          ? retryAfterSec * 1000
          : Math.min(8000, 800 * Math.pow(2.2, attempt - 1)) + Math.floor(Math.random() * 350);
      await sleep(backoffMs);
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Network error calling Brevo";
      if (attempt === maxAttempts) {
        await releaseDailyEmailSlot(quotaCategory);
        await finalizeSendLogEntry({
          logId: claim.logId,
          status: "failed",
          error: lastError,
        });
        return { status: "failed", message: lastError };
      }
      const backoffMs = 800 * Math.pow(2.2, attempt - 1) + Math.floor(Math.random() * 350);
      await sleep(backoffMs);
    }
  }

  await finalizeSendLogEntry({
    logId: claim.logId,
    status: "failed",
    error: lastError,
  });
  return { status: "failed", message: lastError };
}

// ---------------------------------------------------------------------------
// Auth & Double Opt-In Email Templates (Sent from auth.yourdomain.com)
// ---------------------------------------------------------------------------

function esc(s: string): string {
  return (s || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function renderAuthOtpEmail(params: {
  otp: string;
  purpose: "sign-in" | "email-verification" | "double-opt-in";
  expiresMinutes?: number;
}): { subject: string; html: string; text: string } {
  const mins = params.expiresMinutes ?? 5;
  const heading =
    params.purpose === "sign-in"
      ? "Your sign-in code"
      : "Confirm your email & start your briefing";
  const copy =
    params.purpose === "sign-in"
      ? "Enter this single-use 6-digit code on Briefing Studio to sign in to your dashboard. No password needed."
      : "Enter this single-use 6-digit code to verify your email address and activate daily newsletter delivery.";

  const subject = `${params.otp} — ${heading} (Briefing Studio)`;
  const text = `${heading}\n\nCode: ${params.otp}\n\n${copy}\n\nThis code expires in ${mins} minutes and can only be used once. If you didn't request this, you can safely ignore this email.`;
  const html = `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px 12px;background:#fafafa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111111;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e5e5e5;">
    <tr>
      <td style="padding:28px 28px 24px 28px;">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#737373;">Briefing Studio</div>
        <h1 style="font-size:20px;font-weight:700;margin:8px 0 12px 0;color:#111111;">${esc(heading)}</h1>
        <p style="font-size:14px;line-height:1.6;color:#404040;margin:0 0 20px 0;">${esc(copy)}</p>
        <div style="background:#f5f5f5;border:1px solid #e5e5e5;padding:16px 20px;text-align:center;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:30px;font-weight:700;letter-spacing:0.28em;color:#111111;">
          ${esc(params.otp)}
        </div>
        <p style="font-size:12px;line-height:1.5;color:#737373;margin:18px 0 0 0;">
          Expires in ${mins} minutes · Single-use code. If you didn&rsquo;t request this email, you can ignore it safely.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}

export function renderMagicLinkEmail(params: {
  url: string;
  expiresMinutes?: number;
}): { subject: string; html: string; text: string } {
  const mins = params.expiresMinutes ?? 5;
  const subject = "Confirm & sign in to Briefing Studio";
  const text = `Sign in to Briefing Studio\n\nOpen this single-use link to verify your email and sign in to your newsletter dashboard (expires in ${mins} minutes):\n\n${params.url}\n\nIf you didn't request this link, you can safely ignore this email.`;
  const html = `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px 12px;background:#fafafa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111111;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e5e5e5;">
    <tr>
      <td style="padding:28px 28px 24px 28px;">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#737373;">Briefing Studio</div>
        <h1 style="font-size:20px;font-weight:700;margin:8px 0 12px 0;color:#111111;">Sign in &amp; confirm your briefing</h1>
        <p style="font-size:14px;line-height:1.6;color:#404040;margin:0 0 22px 0;">
          Click below to verify your email address, activate daily delivery, and open your personalized newsletter dashboard.
        </p>
        <div style="margin:0 0 22px 0;">
          <a href="${esc(params.url)}" style="display:inline-block;background:#111111;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 24px;border-radius:999px;">
            Confirm &amp; Open Dashboard &rarr;
          </a>
        </div>
        <p style="font-size:12px;line-height:1.5;color:#737373;margin:0;">
          This single-use link expires in ${mins} minutes. If the button doesn&rsquo;t work, paste this URL into your browser:<br />
          <span style="word-break:break-all;color:#525252;">${esc(params.url)}</span>
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}
