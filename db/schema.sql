-- News Letter Creator Postgres Schema (Compatible with Neon, Supabase, or local Postgres)
-- Tables are also auto-initialized on first request by src/lib/db.ts.

CREATE TABLE IF NOT EXISTS subscribers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT 'Reader',
  newsletter_title TEXT NOT NULL DEFAULT 'Daily Briefing',
  profile_json JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'unsubscribed')),
  manage_token TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscribers_status ON subscribers(status);
CREATE INDEX IF NOT EXISTS idx_subscribers_email ON subscribers(email);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscriber_id UUID REFERENCES subscribers(id) ON DELETE SET NULL,
  messages_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  draft_profile_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS digest_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscriber_id UUID NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  subject TEXT NOT NULL,
  html_content TEXT,
  word_count INTEGER NOT NULL DEFAULT 0,
  fact_check_passed BOOLEAN NOT NULL DEFAULT FALSE,
  resend_email_id TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_digest_runs_subscriber_created ON digest_runs(subscriber_id, created_at DESC);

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

CREATE INDEX IF NOT EXISTS idx_sent_history_email_date ON sent_history(subscriber_email, sent_date DESC);
