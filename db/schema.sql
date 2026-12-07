-- =============================================================================
-- Briefing Studio — Full Neon Postgres Schema
-- Includes:
--   1. Self-managed Better Auth tables (passwordless Email OTP + Magic Link + DB rate limits)
--   2. Subscribers (double opt-in, timezone-aware delivery, suppression flags, preference hash)
--   3. Brevo deliverability, suppression list, daily send quota counter, idempotent send log
--   4. Cost-control caches (shared daily story cards + preference-combo digest cache)
--   5. Digest runs (stored rendered HTML for zero-LLM retry on failed sends) & sent history
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Better Auth Core + Rate Limit Tables (exact Better Auth 1.7.x schema)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "user" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL UNIQUE,
  "emailVerified" BOOLEAN NOT NULL DEFAULT FALSE,
  "image" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "session" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "token" TEXT NOT NULL UNIQUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_session_user_id ON "session"("userId");

CREATE TABLE IF NOT EXISTS "account" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "accountId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "accessToken" TEXT,
  "refreshToken" TEXT,
  "idToken" TEXT,
  "accessTokenExpiresAt" TIMESTAMPTZ,
  "refreshTokenExpiresAt" TIMESTAMPTZ,
  "scope" TEXT,
  "password" TEXT, -- Always NULL: passwordless auth only
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_account_user_id ON "account"("userId");

CREATE TABLE IF NOT EXISTS "verification" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "identifier" TEXT NOT NULL,
  "value" TEXT NOT NULL, -- Hashed single-use OTP / magic-link token
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verification_identifier ON "verification"("identifier");

CREATE TABLE IF NOT EXISTS "rateLimit" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "key" TEXT NOT NULL UNIQUE,
  "count" INTEGER NOT NULL DEFAULT 0,
  "lastRequest" BIGINT NOT NULL
);

-- ---------------------------------------------------------------------------
-- 2. Subscribers (Double Opt-In + Timezone Delivery + Preference Hashing)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS subscribers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id TEXT UNIQUE REFERENCES "user"("id") ON DELETE SET NULL,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT 'Reader',
  newsletter_title TEXT NOT NULL DEFAULT 'Daily Briefing',
  profile_json JSONB NOT NULL,
  preference_hash TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'America/New_York',
  delivery_time_local TEXT NOT NULL DEFAULT '08:00', -- HH:MM in subscriber's IANA timezone
  weekdays_only BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'paused', 'unsubscribed', 'suppressed')),
  double_opt_in_confirmed_at TIMESTAMPTZ,
  suppressed_at TIMESTAMPTZ,
  suppressed_reason TEXT,
  manage_token TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscribers_status ON subscribers(status);
CREATE INDEX IF NOT EXISTS idx_subscribers_email ON subscribers(email);
CREATE INDEX IF NOT EXISTS idx_subscribers_auth_user ON subscribers(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_subscribers_pref_hash ON subscribers(preference_hash);
CREATE INDEX IF NOT EXISTS idx_subscribers_delivery_lookup
  ON subscribers(status, double_opt_in_confirmed_at)
  WHERE status = 'active' AND double_opt_in_confirmed_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscriber_id UUID REFERENCES subscribers(id) ON DELETE SET NULL,
  messages_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  draft_profile_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS saved_stories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscriber_id UUID NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
  story_id TEXT NOT NULL,
  story_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(subscriber_id, story_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_stories_subscriber ON saved_stories(subscriber_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 3. Brevo Deliverability: Suppressions, Daily Send Cap & Idempotent Send Log
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS email_suppressions (
  email TEXT PRIMARY KEY,
  reason TEXT NOT NULL
    CHECK (reason IN ('hard_bounce', 'soft_bounce_threshold', 'spam', 'unsubscribed', 'blocked', 'invalid_email', 'manual')),
  source TEXT NOT NULL DEFAULT 'brevo_webhook',
  soft_bounce_count INTEGER NOT NULL DEFAULT 0,
  event_payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS email_daily_usage (
  usage_date DATE PRIMARY KEY, -- UTC date matching Brevo's daily quota reset
  auth_sent INTEGER NOT NULL DEFAULT 0,
  newsletter_sent INTEGER NOT NULL DEFAULT 0,
  other_sent INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS email_send_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscriber_id UUID REFERENCES subscribers(id) ON DELETE SET NULL,
  user_email TEXT NOT NULL,
  email_type TEXT NOT NULL
    CHECK (email_type IN ('auth_otp', 'auth_magic_link', 'double_opt_in', 'newsletter', 'sample', 'welcome')),
  edition_date DATE, -- Local calendar date for newsletters; NULL for auth emails
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'deferred_cap', 'suppressed')),
  provider TEXT NOT NULL DEFAULT 'brevo',
  provider_message_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_send_log_sub_date
  ON email_send_log(subscriber_id, edition_date DESC);
CREATE INDEX IF NOT EXISTS idx_email_send_log_status
  ON email_send_log(status, updated_at DESC);

-- ---------------------------------------------------------------------------
-- 4. Cost Control: Shared Story Cards + Preference-Combo Digest Cache
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS daily_story_cards (
  id BIGSERIAL PRIMARY KEY,
  edition_date DATE NOT NULL,
  card_type TEXT NOT NULL
    CHECK (card_type IN ('story', 'economic_event', 'commodity_note', 'index_note', 'stock_of_day', 'other_mover', 'sports_news', 'sports_sale', 'game_recap', 'misc')),
  card_key TEXT NOT NULL, -- e.g. article SHA256 id, commodity ticker, team name
  card_json JSONB NOT NULL,
  fact_check_passed BOOLEAN NOT NULL DEFAULT TRUE,
  model_used TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(edition_date, card_type, card_key)
);

CREATE INDEX IF NOT EXISTS idx_daily_story_cards_date ON daily_story_cards(edition_date);

CREATE TABLE IF NOT EXISTS digest_cache (
  id BIGSERIAL PRIMARY KEY,
  edition_date DATE NOT NULL,
  preference_hash TEXT NOT NULL,
  market_slot TEXT NOT NULL DEFAULT 'default', -- 'premarket' | 'open'
  digest_json JSONB NOT NULL,
  market_data_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  fact_check_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  word_count INTEGER NOT NULL DEFAULT 0,
  model_used TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(edition_date, preference_hash, market_slot)
);

CREATE INDEX IF NOT EXISTS idx_digest_cache_lookup
  ON digest_cache(edition_date, preference_hash, market_slot);

-- ---------------------------------------------------------------------------
-- 5. Digest Runs (Stored Rendered Content for Zero-LLM Retries) & Sent History
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS digest_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscriber_id UUID NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
  edition_date DATE NOT NULL DEFAULT CURRENT_DATE,
  preference_hash TEXT,
  status TEXT NOT NULL, -- 'generated' | 'sent' | 'failed' | 'deferred_cap' | 'suppressed' | 'dry_run'
  subject TEXT NOT NULL,
  html_content TEXT, -- Stored BEFORE send so retries never re-run the LLM
  word_count INTEGER NOT NULL DEFAULT 0,
  fact_check_passed BOOLEAN NOT NULL DEFAULT FALSE,
  provider_message_id TEXT,
  resend_email_id TEXT, -- Legacy alias kept for backwards compatibility
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_digest_runs_sub_edition
  ON digest_runs(subscriber_id, edition_date);
CREATE INDEX IF NOT EXISTS idx_digest_runs_subscriber_created
  ON digest_runs(subscriber_id, created_at DESC);

CREATE TABLE IF NOT EXISTS sent_history (
  id BIGSERIAL PRIMARY KEY,
  subscriber_email TEXT NOT NULL,
  article_key TEXT NOT NULL,
  title TEXT NOT NULL,
  link TEXT NOT NULL DEFAULT '',
  sent_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(subscriber_email, article_key)
);

CREATE INDEX IF NOT EXISTS idx_sent_history_email_date
  ON sent_history(subscriber_email, sent_date DESC);
