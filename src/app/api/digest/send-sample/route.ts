import { NextRequest, NextResponse } from "next/server";
import { getSubscriberByToken, recordDigestRun } from "@/lib/db";
import { renderPreviewNewsletterHtml } from "@/lib/emailTemplates";
import { sendEmailViaResend } from "@/lib/resend";

function getBaseUrl(req: NextRequest): string {
  const configured = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  const proto = req.headers.get("x-forwarded-proto") || "http";
  const host = req.headers.get("host") || "localhost:3000";
  return `${proto}://${host}`;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { token?: string; liveEngine?: boolean };
    if (!body.token) {
      return NextResponse.json({ error: "Missing subscriber token" }, { status: 400 });
    }

    const subscriber = await getSubscriberByToken(body.token);
    if (!subscriber) {
      return NextResponse.json({ error: "Subscriber not found" }, { status: 404 });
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
        message: "Live newsletter generation started via GitHub Actions. Check your inbox in ~2–3 minutes.",
      });
    }

    // Immediate formatted sample edition via Resend
    const manageUrl = `${getBaseUrl(req)}/manage/${subscriber.manage_token}`;
    const html = renderPreviewNewsletterHtml(subscriber.profile_json, manageUrl);
    const subject = `[Sample Edition] ${subscriber.newsletter_title}`;
    const emailResult = await sendEmailViaResend({
      to: subscriber.email,
      subject,
      html,
    });

    await recordDigestRun({
      subscriber_id: subscriber.id,
      status: emailResult.status === "sent" ? "sample_sent" : emailResult.status,
      subject,
      html_content: html,
      word_count: 420,
      fact_check_passed: true,
      resend_email_id: emailResult.id || null,
      error_message: emailResult.status === "error" ? emailResult.message || null : null,
    });

    return NextResponse.json({ emailResult, subject });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to send sample issue" },
      { status: 500 }
    );
  }
}
