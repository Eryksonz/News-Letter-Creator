-- =============================================================================
-- Migration 001: Self-Managed Better Auth + Brevo Transactional + Cost Control
-- Safe to run on an existing Neon Postgres database (idempotent DDL).
-- =============================================================================

BEGIN;

-- 1. Better Auth core + rate limit tables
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
  "password" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_account_user_id ON "account"("userId");

CREATE TABLE IF NOT EXISTS "verification" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "identifier" TEXT NOT NULL,
  "value" TEXT NOT NULL,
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

-- 2. Upgrade subscribers table for double opt-in, timezone delivery, suppression, and caching
ALTER TABLE subscribers
  ADD COLUMN IF NOT EXISTS auth_user_id TEXT UNIQUE REFERENCES "user"("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS preference_hash TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'America/New_York',
  ADD COLUMN IF NOT EXISTS delivery_time_local TEXT NOT NULL DEFAULT '08:00',
  ADD COLUMN IF NOT EXISTS weekdays_only BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS double_opt_in_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS suppressed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS suppressed_reason TEXT;

-- Expand status CHECK constraint to include 'pending' and 'suppressed'
ALTER TABLE subscribers DROP CONSTRAINT IF EXISTS subscribers_status_check;
ALTER TABLE subscribers
  ADD CONSTRAINT subscribers_status_check
  CHECK (status IN ('pending', 'active', 'paused', 'unsubscribed', 'suppressed'));

ALTER TABLE subscribers ALTER COLUMN status SET DEFAULT 'pending';

-- Backfill timezone & delivery_time_local from profile_json where missing
UPDATE subscribers
SET
  timezone = COALESCE(NULLIF(profile_json->'user'->>'timezone', ''), 'America/New_York'),
  delivery_time_local = COALESCE(
    NULLIF(profile_json->'delivery'->>'time_local', ''),
    NULLIF(profile_json->'delivery'->>'time_et', ''),
    '08:00'
  ),
  weekdays_only = COALESCE((profile_json->'delivery'->>'weekdays_only')::boolean, TRUE)
WHERE delivery_time_local = '08:00' AND profile_json ? 'delivery';

CREATE INDEX IF NOT EXISTS idx_subscribers_auth_user ON subscribers(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_subscribers_pref_hash ON subscribers(preference_hash);
CREATE INDEX IF NOT EXISTS idx_subscribers_delivery_lookup
  ON subscribers(status, double_opt_in_confirmed_at)
  WHERE status = 'active' AND double_opt_in_confirmed_at IS NOT NULL;

-- 3. Synced saved stories for authenticated dashboard users
CREATE TABLE IF NOT EXISTS saved_stories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscriber_id UUID NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
  story_id TEXT NOT NULL,
  story_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(subscriber_id, story_id)
);
CREATE INDEX IF NOT EXISTS idx_saved_stories_subscriber ON saved_stories(subscriber_id, created_at DESC);

-- 4. Brevo suppression list, daily cap counter, and idempotent send log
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
  usage_date DATE PRIMARY KEY,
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
  edition_date DATE,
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

-- 5. Cost-control caches
CREATE TABLE IF NOT EXISTS daily_story_cards (
  id BIGSERIAL PRIMARY KEY,
  edition_date DATE NOT NULL,
  card_type TEXT NOT NULL
    CHECK (card_type IN ('story', 'economic_event', 'commodity_note', 'index_note', 'stock_of_day', 'other_mover', 'sports_news', 'sports_sale', 'game_recap', 'misc')),
  card_key TEXT NOT NULL,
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
  market_slot TEXT NOT NULL DEFAULT 'default',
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

-- 6. Upgrade digest_runs for stored-content retry & provider_message_id
ALTER TABLE digest_runs
  ADD COLUMN IF NOT EXISTS edition_date DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS preference_hash TEXT,
  ADD COLUMN IF NOT EXISTS provider_message_id TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Deduplicate any legacy same-day runs before creating the unique index
DELETE FROM digest_runs a
USING digest_runs b
WHERE a.subscriber_id = b.subscriber_id
  AND a.edition_date = b.edition_date
  AND a.created_at < b.created_at;

CREATE UNIQUE INDEX IF NOT EXISTS idx_digest_runs_sub_edition
  ON digest_runs(subscriber_id, edition_date);

COMMIT;
