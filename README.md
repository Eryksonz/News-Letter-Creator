# Briefing Studio — AI Newsletter Repo Generator

A Next.js (App Router) website where friends or anyone can chat with an AI newsletter editor to design a tailored daily email briefing—and **automatically create a private GitHub repository in their own GitHub account** that runs daily on GitHub Actions and emails their inbox for **$0/month**.

> Powered by a generalized copy of your `newsletterv1` engine inside `engine/`—your original `news-letter-v1` repository is never touched.

---

## How It Works (User Flow)

1. **Dynamic AI Survey / Chatbot (`/`)**:
   - Asks natural, tailored questions about:
     - Sectors outside general markets (*Energy, Tech/AI, Healthcare, Defense, Consumer, Financial Services/Fintech, Real Estate, Industrials, Geopolitics, Crypto, Climate/Renewables*, plus **any custom topic**)
     - Relative **topic weightings** & **Domestic (US) vs. International** balance
     - Tracked **market indexes & commodities** (*S&P 500, Dow, Nasdaq, Russell 2000, FTSE 100, Euro Stoxx 50, Nikkei 225, 10Y Yield, USD Index, WTI, Brent, Henry Hub Nat Gas, Gold, Silver, Copper, Bitcoin, Ethereum*)
     - **Sports & Culture corner**: any NFL/NBA/MLB/NHL teams (major roster/coaching moves + prior-day ESPN box-score recaps + optional team sales), *Music, Movies & TV, Gaming, Science & Space*, or custom misc topics + ignore rules
     - Read time, delivery time (ET), trading days vs. daily, newsletter title, name & email
   - Updates a live **Blueprint** drawer and renders a Desktop/Mobile **Email Preview** matching `newsletterv1`'s clean Light/Dark editorial design.
2. **1-Click GitHub Repository Creation**:
   - The user signs in with **GitHub OAuth** (their chat & blueprint are preserved automatically across login).
   - They enter a repo name (private by default) and paste their own free **Gemini API Key** ([AI Studio](https://aistudio.google.com/apikey)) and free **Resend API Key** ([Resend](https://resend.com/api-keys) — works out-of-the-box with `onboarding@resend.dev` when emailing their own Resend account address).
   - Briefing Studio:
     1. Creates the new repository in **their** GitHub account
     2. Commits a complete, standalone copy of the newsletter engine (`config/profile.json`, `config/catalog.yaml`, `config/feeds.yaml`, `scripts/*`, `requirements.txt`, personalized `README.md`, and a **DST-proof** `.github/workflows/daily_digest.yml`)
     3. Encrypts their `GEMINI_API_KEY`, `RESEND_API_KEY`, and `NEWS_DIGEST_CONTACT` via **Libsodium** directly into their repo's GitHub Actions Secrets (never stored on your server)
     4. Triggers an immediate first `workflow_dispatch` run so their first tailored briefing arrives in ~2–4 minutes
   - Also includes a **Download ZIP** button for anyone who prefers to inspect or push locally.

---

## Quick Local Setup

1. **Create a GitHub OAuth App** (takes ~30 seconds):
   - Go to [GitHub Developer Settings → OAuth Apps → New OAuth App](https://github.com/settings/developers).
   - **Homepage URL:** `http://localhost:3000`
   - **Authorization callback URL:** `http://localhost:3000/api/auth/github/callback`
   - Copy the **Client ID** and **Client Secret**.

2. **Configure `.env`**:
   ```bash
   cp .env.example .env
   ```
   Fill in `GEMINI_API_KEY` (for the onboarding chatbot), `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and a random `SESSION_SECRET`.

3. **Run locally**:
   ```bash
   npm install
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

---

## Deploy to Vercel

1. Push this repo to GitHub and import it into Vercel.
2. Add a second GitHub OAuth App (or update the callback URL) to `https://your-app.vercel.app/api/auth/github/callback`.
3. Set `GEMINI_API_KEY`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `SESSION_SECRET`, and `NEXT_PUBLIC_APP_URL=https://your-app.vercel.app` in Vercel Environment Variables and deploy!
