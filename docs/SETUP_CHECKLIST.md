# Briefing Studio — Production Setup Checklist (Better Auth + Brevo + Neon + Free Cron)

## 1. Neon Postgres Migration

Run the migration against your Neon Postgres database (safe to run repeatedly; tables are also auto-initialized on first request):

```bash
psql "$DATABASE_URL" -f db/migrations/001_better_auth_brevo_cost_control.sql
```

*(For a brand-new empty database, you can run `psql "$DATABASE_URL" -f db/schema.sql` directly.)*

---

## 2. Environment Variables Checklist

### A. Vercel (Next.js Web App & APIs)

| Variable | Required | Example / Notes |
|---|---|---|
| `DATABASE_URL` | Yes | `postgresql://user:pass@ep-xxx.us-east-2.aws.neon.tech/neondb?sslmode=require` |
| `BETTER_AUTH_SECRET` | Yes | 32+ char random secret (`openssl rand -base64 32`) |
| `BETTER_AUTH_URL` | Yes | `https://mydomain.com` (exact production origin, no trailing slash) |
| `NEXT_APP_URL` | Yes | `https://mydomain.com` *(also accepts `NEXT_PUBLIC_APP_URL`)* |
| `BREVO_API_KEY` | Yes | Brevo v3 API key (`xkeysib-...`) from Brevo → SMTP & API → API Keys |
| `BREVO_AUTH_FROM` | Yes | `Briefing Studio <no-reply@auth.mydomain.com>` (login OTPs & magic links) |
| `BREVO_AUTH_REPLY_TO` | Optional | `support@mydomain.com` |
| `BREVO_NEWS_FROM` | Yes | `Daily Briefing <briefing@news.mydomain.com>` (daily newsletters) |
| `BREVO_NEWS_REPLY_TO` | Optional | `reply@news.mydomain.com` |
| `BREVO_DAILY_CAP` | Recommended | `295` (hard daily ceiling under Brevo's ~300/day free tier) |
| `BREVO_AUTH_RESERVE` | Recommended | `40` (slots reserved daily for login codes/magic links so newsletters never starve auth) |
| `BREVO_WEBHOOK_SECRET` | Yes | Random secret (`openssl rand -hex 24`) appended to Brevo webhook URL |
| `UNSUBSCRIBE_SECRET` | Recommended | Random secret (`openssl rand -hex 24`) for RFC 8058 HMAC tokens (falls back to `BETTER_AUTH_SECRET`) |
| `GEMINI_API_KEY` | Yes | Google AI Studio key for onboarding chat |
| `CHAT_MODEL` | Optional | `gemini-3.5-flash-lite` |
| `CRON_SECRET` | Yes | Random secret (`openssl rand -hex 24`) required by `/api/cron/daily-digest` |
| `GITHUB_TOKEN` | Yes | Fine-grained PAT with **Actions: Read and write** on this repo (to dispatch `daily_dispatch.yml`) |
| `GITHUB_REPO` | Yes | `your-username/news-letter-creator` |
| `GITHUB_WORKFLOW_FILE` | Optional | `daily_dispatch.yml` |
| `GITHUB_DEFAULT_BRANCH` | Optional | `main` |

### B. GitHub Actions Secrets & Variables (`Settings → Secrets and variables → Actions`)

**Secrets:**
- `DATABASE_URL` (same Neon Postgres URL)
- `GEMINI_API_KEY` (Google AI Studio key)
- `BREVO_API_KEY` (same Brevo v3 API key)
- `UNSUBSCRIBE_SECRET` (MUST match Vercel so one-click unsubscribe HMAC signatures verify!)
- `BETTER_AUTH_SECRET` (same as Vercel; fallback if `UNSUBSCRIBE_SECRET` unset)
- `NEWS_DIGEST_CONTACT` (e.g. `ops@mydomain.com`, used in RSS `User-Agent`)

**Variables:**
- `NEXT_PUBLIC_APP_URL` (`https://mydomain.com`)
- `BREVO_NEWS_FROM` (`Daily Briefing <briefing@news.mydomain.com>`)
- `BREVO_NEWS_REPLY_TO` (`reply@news.mydomain.com`, optional)
- `BREVO_DAILY_CAP` (`295`)
- `BREVO_AUTH_RESERVE` (`40`)
- `LLM_PROVIDER` (`gemini`)
- `SCORING_MODEL` (`gemini-4-hydrogen`)
- `DIGEST_MODEL` (`gemini-4-hydrogen`)

### C. Cloudflare Workers Cron (`workers/cron-trigger/`)

```bash
cd workers/cron-trigger
npx wrangler secret put APP_URL        # https://mydomain.com
npx wrangler secret put CRON_SECRET    # exact same CRON_SECRET as Vercel
npx wrangler deploy
```

---

## 3. DNS Records Checklist (Separate Auth & Newsletter Subdomains)

In **Brevo → Senders, Domains & Dedicated IPs → Domains**, add **two separate subdomains** so login-email reputation is completely isolated from daily newsletter reputation:
1. `auth.mydomain.com` (for 6-digit OTPs & magic links)
2. `news.mydomain.com` (for daily briefings)

Publish these DNS records at your DNS provider (e.g. Cloudflare DNS — set proxy status to **DNS Only / grey cloud** for all mail records):

### Subdomain 1: `auth.mydomain.com` (Transactional Auth Emails)

| Type | Host / Name | Value | Purpose |
|---|---|---|---|
| `TXT` | `auth` | `brevo-code:<your-brevo-verification-code>` | Brevo domain ownership verification |
| `TXT` | `auth` | `v=spf1 include:spf.brevo.com ~all` | SPF authorization for Brevo |
| `CNAME` | `brevo1._domainkey.auth` | `b1.<account>.dkim.brevo.com` *(exact value from Brevo UI)* | DKIM key 1 |
| `CNAME` | `brevo2._domainkey.auth` | `b2.<account>.dkim.brevo.com` *(exact value from Brevo UI)* | DKIM key 2 |
| `TXT` | `_dmarc.auth` | `v=DMARC1; p=quarantine; rua=mailto:dmarc@mydomain.com; adkim=r; aspf=r; pct=100` | DMARC policy *(start with `p=none` for 1 week, then move to `p=quarantine` / `p=reject`)* |

### Subdomain 2: `news.mydomain.com` (Daily Newsletter Emails)

| Type | Host / Name | Value | Purpose |
|---|---|---|---|
| `TXT` | `news` | `brevo-code:<your-brevo-verification-code>` | Brevo domain ownership verification |
| `TXT` | `news` | `v=spf1 include:spf.brevo.com ~all` | SPF authorization for Brevo |
| `CNAME` | `brevo1._domainkey.news` | `b1.<account>.dkim.brevo.com` *(exact value from Brevo UI)* | DKIM key 1 |
| `CNAME` | `brevo2._domainkey.news` | `b2.<account>.dkim.brevo.com` *(exact value from Brevo UI)* | DKIM key 2 |
| `TXT` | `_dmarc.news` | `v=DMARC1; p=none; rua=mailto:dmarc@mydomain.com; adkim=r; aspf=r; pct=100` | DMARC policy *(monitor reports for 1–2 weeks, then tighten to `p=quarantine`)* |

### Root Domain Safety Record (`mydomain.com`)

| Type | Host / Name | Value | Purpose |
|---|---|---|---|
| `TXT` | `_dmarc` | `v=DMARC1; p=none; rua=mailto:dmarc@mydomain.com` | Baseline root DMARC policy |

---

## 4. Brevo Webhook Setup (Automatic Suppression)

In **Brevo → Transactional → Settings → Webhooks → Add a new webhook**:
- **URL:** `https://mydomain.com/api/webhooks/brevo?secret=<YOUR_BREVO_WEBHOOK_SECRET>`
- **Events to enable:**
  - `Hard Bounce` (immediate permanent suppression)
  - `Soft Bounce` (auto-suppressed after 3 soft bounces in 14 days)
  - `Spam` / `Complaint` (immediate permanent suppression)
  - `Unsubscribed` (immediate suppression + marks subscriber unsubscribed)
  - `Blocked` (immediate suppression)
  - `Invalid Email` (immediate suppression)
  - `Error` / `Deferred` (logged to `email_send_log`)
