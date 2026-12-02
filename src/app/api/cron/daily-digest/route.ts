import { NextRequest, NextResponse } from "next/server";
import { listActiveSubscribersCount } from "@/lib/db";

function isAuthorized(req: NextRequest): boolean {
  const secret = (process.env.CRON_SECRET || "").trim();
  if (!secret) return true; // allow local dev testing when CRON_SECRET is unset
  const auth = req.headers.get("authorization") || "";
  return auth === `Bearer ${secret}`;
}

export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const activeCount = await listActiveSubscribersCount();
    if (activeCount === 0) {
      return NextResponse.json({
        ok: true,
        status: "skipped",
        reason: "No active subscribers in database.",
      });
    }

    const ghToken = (process.env.GITHUB_TOKEN || "").trim();
    const ghRepo = (process.env.GITHUB_REPO || "").trim();
    const wfFile = (process.env.GITHUB_WORKFLOW_FILE || "daily_dispatch.yml").trim();

    if (!ghToken || !ghRepo) {
      return NextResponse.json({
        ok: true,
        status: "ready_for_engine",
        activeSubscribers: activeCount,
        note: "Set GITHUB_TOKEN and GITHUB_REPO in Vercel env vars to auto-dispatch .github/workflows/daily_dispatch.yml from Vercel Cron, or rely directly on the GitHub Actions schedule.",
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
          ref: "main",
          inputs: {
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
      activeSubscribers: activeCount,
      workflow: wfFile,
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
