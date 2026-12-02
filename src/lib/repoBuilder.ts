import fs from "fs";
import path from "path";
import { MARKET_ASSETS, normalizeProfile } from "./catalog";
import type { NewsletterProfile } from "./types";

const STANDALONE_REQUIREMENTS = `python-dotenv
requests
PyYAML
yfinance
pandas
matplotlib
pytz
feedparser
python-dateutil
google-genai
pydantic
trafilatura
googlenewsdecoder
`;

const STANDALONE_GITIGNORE = `.venv/
__pycache__/
*.pyc
.env
data/
output/
*.log
.DS_Store
`;

const STANDALONE_ENV_EXAMPLE = `NEWS_DIGEST_CONTACT=
GEMINI_API_KEY=
RESEND_API_KEY=
RESEND_FROM=Daily Briefing <onboarding@resend.dev>
LLM_PROVIDER=gemini
SCORING_MODEL=gemini-4-hydrogen
DIGEST_MODEL=gemini-4-hydrogen
`;

const ENGINE_SCRIPTS_TO_INCLUDE = [
  "article_window.py",
  "catalog_loader.py",
  "db_store.py",
  "fact_check.py",
  "feed_check.py",
  "fetch_feeds.py",
  "generate_digest.py",
  "llm.py",
  "market_calendar.py",
  "market_data.py",
  "market_sparkline.py",
  "render_email.py",
  "run_digest.py",
  "score_articles.py",
  "send_email.py",
  "sports_recap.py",
  "story_history.py",
  "user_profile.py",
];

function computeUtcCrons(timeEt: string, weekdaysOnly: boolean): {
  edtCron: string;
  estCron: string;
} {
  const match = (timeEt || "10:30").match(/^(\d{1,2}):(\d{2})$/);
  const hh = match ? Math.min(23, Math.max(0, Number(match[1]))) : 10;
  const mm = match ? Math.min(59, Math.max(0, Number(match[2]))) : 30;
  const dow = weekdaysOnly ? "1-5" : "*";

  // EDT = UTC-4 -> UTC = ET + 4; EST = UTC-5 -> UTC = ET + 5
  const edtHour = (hh + 4) % 24;
  const estHour = (hh + 5) % 24;

  return {
    edtCron: `${mm} ${edtHour} * * ${dow}`,
    estCron: `${mm} ${estHour} * * ${dow}`,
  };
}

function buildWorkflowYaml(profile: NewsletterProfile): string {
  const title = profile.newsletter_title.replaceAll('"', "'");
  const { edtCron, estCron } = computeUtcCrons(
    profile.delivery.time_et,
    profile.delivery.weekdays_only
  );

  return `name: "${title}"

on:
  # DST-proof dual schedule for ${profile.delivery.time_et} ET (${profile.delivery.weekdays_only ? "US trading days" : "daily"}):
  #   - "${edtCron}" runs in EDT (UTC-4)
  #   - "${estCron}" runs in EST (UTC-5)
  # scripts/run_digest.py automatically checks EDT/EST and NYSE holidays so it never double-sends.
  schedule:
    - cron: "${edtCron}"
    - cron: "${estCron}"
  workflow_dispatch:
    inputs:
      dry_run:
        description: "Generate preview HTML artifact without sending email via Resend"
        required: false
        type: boolean
        default: false
      force:
        description: "Bypass US market-holiday / weekend guard"
        required: false
        type: boolean
        default: true

permissions:
  contents: read

concurrency:
  group: daily-news-digest
  cancel-in-progress: false

jobs:
  send_digest:
    name: Build and Send Daily Briefing
    runs-on: ubuntu-latest
    timeout-minutes: 25

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Python
        uses: actions/setup-python@v5
        with:
          python-version: "3.11"
          cache: "pip"
          cache-dependency-path: requirements.txt

      - name: Install dependencies
        run: |
          python -m pip install --upgrade pip
          pip install -r requirements.txt

      - name: Restore sent-story history cache
        uses: actions/cache/restore@v4
        with:
          path: data/sent_history.json
          key: digest-history-\${{ github.run_id }}
          restore-keys: |
            digest-history-

      - name: Run daily newsletter pipeline
        env:
          GEMINI_API_KEY: \${{ secrets.GEMINI_API_KEY }}
          RESEND_API_KEY: \${{ secrets.RESEND_API_KEY }}
          NEWS_DIGEST_CONTACT: \${{ secrets.NEWS_DIGEST_CONTACT }}
          RESEND_FROM: \${{ vars.RESEND_FROM || 'Daily Briefing <onboarding@resend.dev>' }}
          LLM_PROVIDER: \${{ vars.LLM_PROVIDER || 'gemini' }}
          SCORING_MODEL: \${{ vars.SCORING_MODEL || 'gemini-4-hydrogen' }}
          DIGEST_MODEL: \${{ vars.DIGEST_MODEL || 'gemini-4-hydrogen' }}
        run: |
          if [ "\${{ github.event_name }}" = "schedule" ]; then
            if [ "\${{ github.event.schedule }}" = "${edtCron}" ]; then
              ARGS="--schedule-mode edt_only"
            else
              ARGS="--schedule-mode est_only"
            fi
          else
            ARGS="--schedule-mode trading_day_only"
            if [ "\${{ inputs.dry_run }}" = "true" ]; then
              ARGS="$ARGS --dry-run"
            fi
            if [ "\${{ inputs.force }}" = "true" ]; then
              ARGS="$ARGS --force"
            fi
          fi
          python -u scripts/run_digest.py $ARGS

      - name: Save sent-story history cache
        if: success() && inputs.dry_run != true && hashFiles('data/sent_history.json') != ''
        uses: actions/cache/save@v4
        with:
          path: data/sent_history.json
          key: digest-history-\${{ github.run_id }}

      - name: Upload preview HTML (dry-run only)
        if: inputs.dry_run == true
        uses: actions/upload-artifact@v4
        with:
          name: daily-digest-preview
          path: output/digest_*.html
          if-no-files-found: ignore
          retention-days: 7
`;
}

function buildPersonalizedReadme(profile: NewsletterProfile): string {
  const topicLines = profile.topics
    .map((t) => `- **${t.name}** — ${Math.round(t.weight * 100)}%`)
    .join("\n");
  const marketLabels = [...profile.markets.indexes, ...profile.markets.commodities]
    .map((id) => MARKET_ASSETS.find((a) => a.id === id)?.name || id)
    .join(", ");
  const sportsLine =
    profile.sports.teams.length > 0
      ? `- **Sports Teams:** ${profile.sports.teams.join(", ")}${profile.sports.include_game_recaps ? " (with prior-day game recaps)" : ""}`
      : "";
  const miscLine =
    profile.misc_topics.length > 0
      ? `- **Culture & Misc:** ${profile.misc_topics.map((m) => m.name).join(", ")}`
      : "";

  return `# ${profile.newsletter_title}

Personalized daily email newsletter generated by **Briefing Studio** and delivered automatically via **GitHub Actions + Gemini + Resend**.

## Your Configuration

- **Recipient:** ${profile.user.name} (\`${profile.user.email}\`)
- **Schedule:** ${profile.delivery.weekdays_only ? "US trading days (NYSE calendar)" : "Daily"} around **${profile.delivery.time_et} ET**
- **Target Length:** ~${profile.format.target_read_minutes} min read (up to ${profile.format.stories.max} top stories)
- **Geography:** ${Math.round(profile.geography.us * 100)}% Domestic (US) / ${Math.round(profile.geography.global * 100)}% International
${marketLabels ? `- **Tracked Markets & Commodities:** ${marketLabels}` : ""}
${sportsLine}
${miscLine}

### Topic Weightings
${topicLines}

---

## How to Customize Anytime

- **Edit topics, weights, markets, or email:** Update [\`config/profile.json\`](./config/profile.json) directly in GitHub and commit.
- **Send an edition right now:** Open the **Actions** tab → **${profile.newsletter_title}** → **Run workflow** → check \`force = true\`.
- **Update API keys:** Go to **Settings → Secrets and variables → Actions** to update \`GEMINI_API_KEY\` or \`RESEND_API_KEY\`.
- **Pause delivery:** Go to **Actions → ${profile.newsletter_title} → ⋯ → Disable workflow**.

## Local Testing

\`\`\`bash
python -m venv .venv
pip install -r requirements.txt
cp .env.example .env   # add GEMINI_API_KEY and RESEND_API_KEY
python scripts/run_digest.py --dry-run --force
\`\`\`
`;
}

export function suggestRepoName(profile: NewsletterProfile): string {
  const base = (profile.newsletter_title || `${profile.user.name || "my"}-daily-briefing`)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || "my-daily-briefing";
}

export function buildStandaloneRepoFiles(
  rawProfile: NewsletterProfile
): Record<string, string> {
  const profile = normalizeProfile(rawProfile);
  const engineDir = path.join(process.cwd(), "engine");
  const files: Record<string, string> = {};

  // 1. Personalized profile.json
  files["config/profile.json"] = JSON.stringify(profile, null, 2) + "\n";

  // 2. Copy catalog.yaml & base feeds.yaml from engine/config/
  const catalogPath = path.join(engineDir, "config", "catalog.yaml");
  const feedsPath = path.join(engineDir, "config", "feeds.yaml");
  if (fs.existsSync(catalogPath)) {
    files["config/catalog.yaml"] = fs.readFileSync(catalogPath, "utf-8");
  }
  if (fs.existsSync(feedsPath)) {
    files["config/feeds.yaml"] = fs.readFileSync(feedsPath, "utf-8");
  }

  // 3. Copy standalone Python engine scripts
  for (const scriptName of ENGINE_SCRIPTS_TO_INCLUDE) {
    const fullPath = path.join(engineDir, "scripts", scriptName);
    if (fs.existsSync(fullPath)) {
      files[`scripts/${scriptName}`] = fs.readFileSync(fullPath, "utf-8");
    }
  }

  // 4. Workflow, requirements, README, .gitignore, .env.example
  files[".github/workflows/daily_digest.yml"] = buildWorkflowYaml(profile);
  files["requirements.txt"] = STANDALONE_REQUIREMENTS;
  files[".gitignore"] = STANDALONE_GITIGNORE;
  files[".env.example"] = STANDALONE_ENV_EXAMPLE;
  files["README.md"] = buildPersonalizedReadme(profile);

  return files;
}
