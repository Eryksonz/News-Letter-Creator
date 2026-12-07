/**
 * Cloudflare Workers Cron Trigger (Free Tier: 100,000 requests/day).
 * Runs every 15 minutes (`*\/15 * * * *`) and pings your Next.js `/api/cron/daily-digest`
 * endpoint, which checks which subscribers' local delivery time has arrived in their own
 * timezone and dispatches GitHub Actions ONLY when >= 1 subscriber is due.
 *
 * Deploy (free):
 *   cd workers/cron-trigger
 *   npx wrangler secret put APP_URL        # e.g. https://your-app.vercel.app
 *   npx wrangler secret put CRON_SECRET    # same CRON_SECRET as Vercel
 *   npx wrangler deploy
 */

interface Env {
  APP_URL: string;
  CRON_SECRET: string;
}

const worker = {
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    const base = (env.APP_URL || "").trim().replace(/\/+$/, "");
    if (!base) {
      console.error("[CRON WORKER] APP_URL secret is not configured.");
      return;
    }

    const url = `${base}/api/cron/daily-digest`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.CRON_SECRET || ""}`,
        "User-Agent": "BriefingStudio-CloudflareCron/1.0",
      },
    });
    const text = await res.text();
    console.log(`[CRON WORKER] ${res.status} ${text.slice(0, 300)}`);
    if (!res.ok) {
      throw new Error(`Cron endpoint returned HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
  },
};

export default worker;
