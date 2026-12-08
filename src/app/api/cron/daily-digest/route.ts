import { NextRequest, NextResponse } from "next/server";
import { getDailyEmailQuotaStatus, listDueSubscribers } from "@/lib/db";

function isAuthorized(req: NextRequest): boolean {
  const secret = (process.env.CRON_SECRET || "").trim();
  if (!secret) return process.env.NODE_ENV !== "production";
  const auth = (req.headers.get("authorization") || "").trim();
  const headerSecret = (req.headers.get("x-cron-secret") || "").trim();
  const querySecret = (req.nextUrl.searchParams.get("secret") || "").trim();
  return auth === `Bearer ${secret}` || headerSecret === secret || querySecret === secret;
}

/**
 * Frequent timezone-aware cron endpoint (`GET` / `POST /api/cron/daily-digest`).
 * Called every 15 minutes by Cloudflare Workers Cron (free), cron-job.org, or Vercel Cron.
 *
 * 1. Finds verified, active, non-suppressed subscribers whose local delivery time
 *    has arrived in their own IANA timezone and who haven't been sent today's edition.
 * 2. Checks the Brevo daily send counter (protecting the auth login email reserve).
 * 3. Only dispatches GitHub Actions `workflow_dispatch` when >= 1 subscriber is due,
 *    consuming 0 runner minutes and 0 LLM calls on empty ticks.
 */
export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const quota = await getDailyEmailQuotaStatus();
    if (quota.remainingForNewsletters <= 0) {
      return NextResponse.json({
        ok: true,
        status: "deferred_cap",
        reason: `Daily newsletter budget exhausted (${quota.newsletterSent} newsletters, ${quota.authSent} auth emails sent; ${quota.authReserve} reserved for logins).`,
        quota,
      });
    }

    const due = await listDueSubscribers(new Date());
    if (due.length === 0) {
      return NextResponse.json({
        ok: true,
        status: "idle",
        dueSubscribers: 0,
        quota: {
          remainingForNewsletters: quota.remainingForNewsletters,
          totalSent: quota.totalSent,
          dailyCap: quota.dailyCap,
        },
      });
    }

    const ghToken = (process.env.GITHUB_TOKEN || "").trim();
    const ghRepo = (process.env.GITHUB_REPO || "").trim();
    const wfFile = (process.env.GITHUB_WORKFLOW_FILE || "daily_dispatch.yml").trim();

    if (!ghToken || !ghRepo) {
      return NextResponse.json({
        ok: true,
        status: "ready_for_engine",
        dueSubscribers: due.length,
        retryOnlyCount: due.filter((d) => d.hasStoredRetryHtml).length,
        quota,
        note: "Set GITHUB_TOKEN and GITHUB_REPO to auto-dispatch .github/workflows/daily_dispatch.yml, or run `python engine/scripts/run_digest.py --from-db --due-only` directly.",
      });
    }

    const resp = await fetch(
      `https://api.github.com/repos/${ghRepo}/actions/workflows/${wfFile}/dispatches`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ghToken}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ref: process.env.GITHUB_DEFAULT_BRANCH || "main",
          inputs: {
            due_only: "true",
            force: "false",
            dry_run: "false",
          },
        }),
      }
    );

    if (!resp.ok) {
      const txt = await resp.text();
      return NextResponse.json(
        { ok: false, error: `GitHub dispatch failed (${resp.status}): ${txt.slice(0, 300)}` },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      status: "dispatched",
      dueSubscribers: due.length,
      retryOnlyCount: due.filter((d) => d.hasStoredRetryHtml).length,
      workflow: wfFile,
      quota: {
        remainingForNewsletters: quota.remainingForNewsletters,
        totalSent: quota.totalSent,
        dailyCap: quota.dailyCap,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Cron trigger failed" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
