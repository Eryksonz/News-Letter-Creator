import { NextRequest, NextResponse } from "next/server";
import { getServerAuthSession } from "@/lib/auth";
import { sendTransactionalEmail } from "@/lib/brevo";
import {
  getSubscriberByAuthUser,
  getSubscriberByToken,
  recordDigestRun,
} from "@/lib/db";
import { renderPreviewNewsletterHtml } from "@/lib/emailTemplates";
import { buildUnsubscribeUrl } from "@/lib/unsubscribe";

function getBaseUrl(req: NextRequest): string {
  const configured = (
    process.env.NEXT_APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.BETTER_AUTH_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  if (configured) return configured;
  const proto = req.headers.get("x-forwarded-proto") || "http";
  const host = req.headers.get("host") || "localhost:3000";
  return `${proto}://${host}`;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { token?: string; liveEngine?: boolean };

    // Prefer authenticated Better Auth session; fallback to legacy manage token
    const session = await getServerAuthSession();
    let subscriber = session?.user?.email
      ? await getSubscriberByAuthUser(session.user.id, session.user.email)
      : null;

    if (!subscriber && body.token) {
      subscriber = await getSubscriberByToken(body.token);
    }

    if (!subscriber) {
      return NextResponse.json({ error: "Sign in required or subscriber not found" }, { status: 401 });
    }

    if (!subscriber.double_opt_in_confirmed_at) {
      return NextResponse.json(
        { error: "Please confirm your email address before receiving newsletters." },
        { status: 403 }
      );
    }

    // Optional: trigger full live Python engine via GitHub Actions workflow_dispatch
    if (body.liveEngine) {
      const ghToken = (process.env.GITHUB_TOKEN || "").trim();
      const ghRepo = (process.env.GITHUB_REPO || "").trim();
      const wfFile = (process.env.GITHUB_WORKFLOW_FILE || "daily_dispatch.yml").trim();
      if (!ghToken || !ghRepo) {
        return NextResponse.json(
          {
            error:
              "GITHUB_TOKEN and GITHUB_REPO are not set. Run `python engine/scripts/run_digest.py --from-db --user-id " +
              subscriber.id +
              " --force` locally, or configure GitHub dispatch in .env.",
          },
          { status: 400 }
        );
      }

      const ghResp = await fetch(
        `https://api.github.com/repos/${ghRepo}/actions/workflows/${wfFile}/dispatches`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${ghToken}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            ref: "main",
            inputs: {
              user_id: subscriber.id,
              force: "true",
              dry_run: "false",
            },
          }),
        }
      );

      if (!ghResp.ok) {
        const text = await ghResp.text();
        return NextResponse.json(
          { error: `GitHub Actions dispatch failed (${ghResp.status}): ${text.slice(0, 300)}` },
          { status: 502 }
        );
      }

      return NextResponse.json({
        status: "dispatched",
        message: "Live newsletter generation started. Check your inbox in ~2–3 minutes.",
      });
    }

    // Immediate formatted sample edition via Brevo (with RFC 8058 unsubscribe headers!)
    const baseUrl = getBaseUrl(req);
    const dashboardUrl = `${baseUrl}/dashboard`;
    const unsubscribeUrl = buildUnsubscribeUrl(baseUrl, {
      subId: subscriber.id,
      email: subscriber.email,
    });
    const html = renderPreviewNewsletterHtml(subscriber.profile_json, dashboardUrl);
    const subject = `[Sample Edition] ${subscriber.newsletter_title}`;

    const emailResult = await sendTransactionalEmail({
      to: subscriber.email,
      toName: subscriber.name,
      subject,
      html,
      emailType: "sample",
      subscriberId: subscriber.id,
      unsubscribeUrl,
      tags: ["sample"],
    });

    await recordDigestRun({
      subscriber_id: subscriber.id,
      status: emailResult.status === "sent" ? "sample_sent" : emailResult.status,
      subject,
      html_content: html,
      word_count: 420,
      fact_check_passed: true,
      provider_message_id: emailResult.messageId || null,
      error_message:
        emailResult.status !== "sent" ? emailResult.message || null : null,
    });

    return NextResponse.json({ emailResult, subject });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to send sample issue" },
      { status: 500 }
    );
  }
}
