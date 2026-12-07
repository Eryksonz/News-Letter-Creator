# Briefing Studio — Personalized Daily Newsletter

A hosted Next.js (App Router) + Python daily briefing platform where readers design a tailored, fact-checked email newsletter—covering markets, sectors, commodities, sports, culture, and custom beats—and receive it automatically in their inbox on their local schedule.

Zero passwords, zero API keys, and zero external accounts required.

---

## How It Works

1. **6-Step Onboarding Wizard (`/`)**:
   - Configure sectors (*Markets, Energy, Tech/AI, Healthcare, Defense, Consumer, Financial Services/Fintech, Real Estate, Industrials, Geopolitics, Crypto, Climate*) plus any custom topic.
   - Dial in relative **topic weightings**, **Domestic (US) vs. International** balance, and target read length.
   - Pick tracked **market indexes & commodities** (*S&P 500, Dow, Nasdaq, Russell 2000, FTSE 100, Euro Stoxx 50, Nikkei 225, 10Y Yield, USD Index, WTI, Brent, Henry Hub Nat Gas, Gold, Silver, Copper, Bitcoin, Ethereum*), Economic Events, and Stock of the Day.
   - Add **Sports & Culture** teams/beats and custom editorial topics.
   - Choose **Weekdays** or **Every day**, **Local delivery time**, and **Timezone**.
   - Confirm email via **passwordless double opt-in** (6-digit OTP code or one-click magic link).

2. **Passwordless Accounts & Dashboard (`/login`, `/dashboard`)**:
   - Powered by **Better Auth** on **Neon Postgres** (Email OTP + Magic Link only; no passwords stored; hashed single-use codes; database-backed rate limiting; `httpOnly` session cookies).
   - Readers can edit topics, weights, markets, sections, and delivery schedule anytime, browse live stories in web or email view, send a sample edition, pause/resume delivery, or unsubscribe in one click.

3. **Automated Daily Delivery & Cost-Controlled Engine**:
   - **Brevo Transactional Email API** sends auth emails from `auth.briefingstudio.online` and daily newsletters from `news.briefingstudio.online` with SPF/DKIM/DMARC, RFC 8058 one-click unsubscribe (`/api/unsubscribe`), daily send-cap protection, and bounce/spam suppression webhooks (`/api/webhooks/brevo`).
   - **Timezone-aware dispatch** (`/api/cron/daily-digest` + GitHub Actions `daily_dispatch.yml`) delivers each subscriber's edition at their chosen local morning time.
   - **Shared collection & scoring** (`engine/scripts/run_digest.py`) collects feeds and scores stories once per run, reuses cached renders (`digest_cache`) for identical profiles, and persists HTML in `digest_runs` before sending for zero-LLM retries.

---

## Local Development

1. Configure `.env` from `.env.example` (see [docs/SETUP_CHECKLIST.md](./docs/SETUP_CHECKLIST.md) for the full Neon, Brevo, Better Auth, and Vercel environment setup).
2. Run database migrations and start the dev server:
   ```bash
   npm install
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).
