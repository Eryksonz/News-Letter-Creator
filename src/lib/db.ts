import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import type {
  DigestRunRecord,
  EmailSendLogRecord,
  EmailType,
  NewsletterProfile,
  StoryItem,
  SubscriberRecord,
  SubscriberStatus,
} from "./types";
import { normalizeProfile } from "./catalog";

const DATABASE_URL = (
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  ""
)
  .trim()
  .replace(/^['"]|['"]$/g, "");
export const HAS_POSTGRES =
  DATABASE_URL.startsWith("postgres://") || DATABASE_URL.startsWith("postgresql://");

let pool: Pool | null = null;
let schemaReady = false;

export function getDbPool(): Pool {
  if (!pool) {
    const needsSsl =
      DATABASE_URL.includes("sslmode=require") ||
      DATABASE_URL.includes(".neon.tech") ||
      DATABASE_URL.includes(".supabase.co") ||
      DATABASE_URL.includes(".supabase.com");
    pool = new Pool({
      connectionString: DATABASE_URL,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
      max: 5,
    });
  }
  return pool;
}

/**
 * Deterministic preference fingerprint used by both Next.js and Python engine
 * so subscribers with the exact same topic/market/section/read-length preferences
 * share a single cached LLM digest synthesis per day.
 */
export function computePreferenceHash(rawProfile: NewsletterProfile): string {
  const p = normalizeProfile(rawProfile);
  const canonical = {
    topics: [...p.topics]
      .map((t) => ({
        name: t.name.trim().toLowerCase(),
        weight: Math.round(t.weight * 100),
        focus: [...(t.focus || [])].map((f) => f.trim().toLowerCase()).sort(),
        search_terms: [...(t.search_terms || [])].map((s) => s.trim().toLowerCase()).sort(),
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    geography: {
      us: Math.round((p.geography?.us ?? 0.7) * 100),
      global: Math.round((p.geography?.global ?? 0.3) * 100),
    },
    markets: {
      indexes: [...(p.markets?.indexes || [])].map((x) => x.toLowerCase()).sort(),
      commodities: [...(p.markets?.commodities || [])].map((x) => x.toLowerCase()).sort(),
    },
    sections: [...(p.format?.sections || [])].sort(),
    max_stories: p.format?.stories?.max ?? 5,
    target_read_minutes: p.format?.target_read_minutes ?? 5,
    sports: {
      teams: [...(p.sports?.teams || [])].map((t) => t.trim().toLowerCase()).sort(),
      include_game_recaps: Boolean(p.sports?.include_game_recaps),
      include_team_sales: Boolean(p.sports?.include_team_sales),
    },
    misc_topics: [...(p.misc_topics || [])]
      .map((m) => m.name.trim().toLowerCase())
      .sort(),
    ignore: [...(p.ignore || [])].map((i) => i.trim().toLowerCase()).sort(),
  };

  return crypto
    .createHash("sha256")
    .update(JSON.stringify(canonical))
    .digest("hex")
    .slice(0, 24);
}

export async function ensureSchema(): Promise<void> {
  if (!HAS_POSTGRES || schemaReady) return;
  const client = getDbPool();
  await client.query(`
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
    CREATE TABLE IF NOT EXISTS "verification" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "identifier" TEXT NOT NULL,
      "value" TEXT NOT NULL,
      "expiresAt" TIMESTAMPTZ NOT NULL,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS "rateLimit" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "key" TEXT NOT NULL UNIQUE,
      "count" INTEGER NOT NULL DEFAULT 0,
      "lastRequest" BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscribers (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      auth_user_id TEXT UNIQUE REFERENCES "user"("id") ON DELETE SET NULL,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL DEFAULT 'Reader',
      newsletter_title TEXT NOT NULL DEFAULT 'Daily Briefing',
      profile_json JSONB NOT NULL,
      preference_hash TEXT NOT NULL DEFAULT '',
      timezone TEXT NOT NULL DEFAULT 'America/New_York',
      delivery_time_local TEXT NOT NULL DEFAULT '08:00',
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

    ALTER TABLE subscribers
      ADD COLUMN IF NOT EXISTS auth_user_id TEXT UNIQUE REFERENCES "user"("id") ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS preference_hash TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'America/New_York',
      ADD COLUMN IF NOT EXISTS delivery_time_local TEXT NOT NULL DEFAULT '08:00',
      ADD COLUMN IF NOT EXISTS weekdays_only BOOLEAN NOT NULL DEFAULT TRUE,
      ADD COLUMN IF NOT EXISTS double_opt_in_confirmed_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS suppressed_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS suppressed_reason TEXT;

    CREATE TABLE IF NOT EXISTS saved_stories (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      subscriber_id UUID NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
      story_id TEXT NOT NULL,
      story_json JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(subscriber_id, story_id)
    );

    CREATE TABLE IF NOT EXISTS email_suppressions (
      email TEXT PRIMARY KEY,
      reason TEXT NOT NULL,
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
      email_type TEXT NOT NULL,
      edition_date DATE,
      idempotency_key TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'queued',
      provider TEXT NOT NULL DEFAULT 'brevo',
      provider_message_id TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS daily_story_cards (
      id BIGSERIAL PRIMARY KEY,
      edition_date DATE NOT NULL,
      card_type TEXT NOT NULL,
      card_key TEXT NOT NULL,
      card_json JSONB NOT NULL,
      fact_check_passed BOOLEAN NOT NULL DEFAULT TRUE,
      model_used TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(edition_date, card_type, card_key)
    );

    ALTER TABLE daily_story_cards
      DROP CONSTRAINT IF EXISTS daily_story_cards_card_type_check;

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

    CREATE TABLE IF NOT EXISTS digest_runs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      subscriber_id UUID NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
      edition_date DATE NOT NULL DEFAULT CURRENT_DATE,
      preference_hash TEXT,
      status TEXT NOT NULL,
      subject TEXT NOT NULL,
      html_content TEXT,
      word_count INTEGER NOT NULL DEFAULT 0,
      fact_check_passed BOOLEAN NOT NULL DEFAULT FALSE,
      provider_message_id TEXT,
      resend_email_id TEXT,
      error_message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE digest_runs
      ADD COLUMN IF NOT EXISTS edition_date DATE NOT NULL DEFAULT CURRENT_DATE,
      ADD COLUMN IF NOT EXISTS preference_hash TEXT,
      ADD COLUMN IF NOT EXISTS provider_message_id TEXT,
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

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

    CREATE TABLE IF NOT EXISTS story_enrichment_cache (
      cache_key TEXT PRIMARY KEY,
      keep BOOLEAN NOT NULL,
      quality_score INT NOT NULL,
      clean_summary TEXT,
      insight TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS digest_charts (
      id TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL DEFAULT 'image/png',
      data BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  schemaReady = true;
}

// ---------------------------------------------------------------------------
// Local JSON fallback (only used when DATABASE_URL is unset during local dev)
// ---------------------------------------------------------------------------

interface LocalDbFile {
  subscribers: SubscriberRecord[];
  digest_runs: DigestRunRecord[];
  suppressions: Record<string, { reason: string; source: string; soft_bounce_count: number; updated_at: string }>;
  daily_usage: Record<string, { auth_sent: number; newsletter_sent: number; other_sent: number }>;
  send_log: EmailSendLogRecord[];
  saved_stories: Record<string, StoryItem[]>;
}

function localDbPath(): string {
  return path.join(process.cwd(), "data", "local_db.json");
}

function readLocalDb(): LocalDbFile {
  const p = localDbPath();
  if (!fs.existsSync(p)) {
    return {
      subscribers: [],
      digest_runs: [],
      suppressions: {},
      daily_usage: {},
      send_log: [],
      saved_stories: {},
    };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(p, "utf-8")) as Partial<LocalDbFile>;
    return {
      subscribers: parsed.subscribers || [],
      digest_runs: parsed.digest_runs || [],
      suppressions: parsed.suppressions || {},
      daily_usage: parsed.daily_usage || {},
      send_log: parsed.send_log || [],
      saved_stories: parsed.saved_stories || {},
    };
  } catch {
    return {
      subscribers: [],
      digest_runs: [],
      suppressions: {},
      daily_usage: {},
      send_log: [],
      saved_stories: {},
    };
  }
}

function writeLocalDb(db: LocalDbFile): void {
  const p = localDbPath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(db, null, 2), "utf-8");
}

// ---------------------------------------------------------------------------
// Public DB API — Subscribers & Double Opt-In
// ---------------------------------------------------------------------------

export function getStorageMode(): "postgres" | "local-json" {
  return HAS_POSTGRES ? "postgres" : "local-json";
}

function generateToken(): string {
  return crypto.randomBytes(24).toString("hex");
}

function resolveTimezone(profile: NewsletterProfile): string {
  const tz = (profile.user?.timezone || "America/New_York").trim();
  try {
    Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return tz;
  } catch {
    return "America/New_York";
  }
}

function resolveDeliveryTimeLocal(profile: NewsletterProfile): string {
  const raw = (profile.delivery?.time_local || profile.delivery?.time_et || "08:00").trim();
  return /^\d{1,2}:\d{2}$/.test(raw)
    ? raw.padStart(5, "0")
    : "08:00";
}

export async function upsertSubscriber(
  rawProfile: NewsletterProfile,
  opts?: {
    authUserId?: string | null;
    emailVerified?: boolean;
  }
): Promise<{ subscriber: SubscriberRecord; isNew: boolean }> {
  const profile = normalizeProfile(rawProfile);
  const email = profile.user.email.trim().toLowerCase();
  if (!email || !email.includes("@")) {
    throw new Error("A valid email address is required.");
  }
  const name = profile.user.name.trim() || email.split("@")[0];
  const timezone = resolveTimezone(profile);
  const deliveryTimeLocal = resolveDeliveryTimeLocal(profile);
  const weekdaysOnly = Boolean(profile.delivery?.weekdays_only ?? true);
  profile.user.email = email;
  profile.user.name = name;
  profile.user.timezone = timezone;
  profile.delivery.time_local = deliveryTimeLocal;
  const title = (profile.newsletter_title || `${name}'s Daily Briefing`).trim();
  profile.newsletter_title = title;
  const prefHash = computePreferenceHash(profile);

  // Check suppression list before activating
  const suppressed = await isEmailSuppressed(email);
  const verifiedNow = Boolean(opts?.emailVerified) && !suppressed;
  const initialStatus: SubscriberStatus = suppressed
    ? "suppressed"
    : verifiedNow
      ? "active"
      : "pending";

  if (HAS_POSTGRES) {
    await ensureSchema();
    const p = getDbPool();
    const existing = await p.query<SubscriberRecord>(
      `SELECT * FROM subscribers WHERE email = $1`,
      [email]
    );
    if (existing.rows.length > 0) {
      const prev = existing.rows[0];
      const nextStatus: SubscriberStatus =
        prev.status === "suppressed"
          ? "suppressed"
          : verifiedNow || prev.double_opt_in_confirmed_at
            ? prev.status === "paused"
              ? "paused"
              : "active"
            : "pending";
      const updated = await p.query<SubscriberRecord>(
        `UPDATE subscribers
         SET name = $1,
             newsletter_title = $2,
             profile_json = $3::jsonb,
             preference_hash = $4,
             timezone = $5,
             delivery_time_local = $6,
             weekdays_only = $7,
             auth_user_id = COALESCE($8, auth_user_id),
             status = $9,
             double_opt_in_confirmed_at = COALESCE(double_opt_in_confirmed_at, $10),
             updated_at = NOW()
         WHERE email = $11
         RETURNING *`,
        [
          name,
          title,
          JSON.stringify(profile),
          prefHash,
          timezone,
          deliveryTimeLocal,
          weekdaysOnly,
          opts?.authUserId || null,
          nextStatus,
          verifiedNow ? new Date().toISOString() : null,
          email,
        ]
      );
      return { subscriber: updated.rows[0], isNew: false };
    }

    const token = generateToken();
    const inserted = await p.query<SubscriberRecord>(
      `INSERT INTO subscribers (
         auth_user_id, email, name, newsletter_title, profile_json,
         preference_hash, timezone, delivery_time_local, weekdays_only,
         status, double_opt_in_confirmed_at, manage_token
       )
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        opts?.authUserId || null,
        email,
        name,
        title,
        JSON.stringify(profile),
        prefHash,
        timezone,
        deliveryTimeLocal,
        weekdaysOnly,
        initialStatus,
        verifiedNow ? new Date().toISOString() : null,
        token,
      ]
    );
    return { subscriber: inserted.rows[0], isNew: true };
  }

  // Local dev fallback
  const db = readLocalDb();
  const now = new Date().toISOString();
  const idx = db.subscribers.findIndex((s) => s.email === email);
  if (idx >= 0) {
    const prev = db.subscribers[idx];
    const updated: SubscriberRecord = {
      ...prev,
      auth_user_id: opts?.authUserId || prev.auth_user_id || null,
      name,
      newsletter_title: title,
      profile_json: profile,
      preference_hash: prefHash,
      timezone,
      delivery_time_local: deliveryTimeLocal,
      weekdays_only: weekdaysOnly,
      status:
        prev.status === "suppressed"
          ? "suppressed"
          : verifiedNow || prev.double_opt_in_confirmed_at
            ? prev.status === "paused"
              ? "paused"
              : "active"
            : "pending",
      double_opt_in_confirmed_at:
        prev.double_opt_in_confirmed_at || (verifiedNow ? now : null),
      updated_at: now,
    };
    db.subscribers[idx] = updated;
    writeLocalDb(db);
    return { subscriber: updated, isNew: false };
  }

  const created: SubscriberRecord = {
    id: crypto.randomUUID(),
    auth_user_id: opts?.authUserId || null,
    email,
    name,
    newsletter_title: title,
    profile_json: profile,
    preference_hash: prefHash,
    timezone,
    delivery_time_local: deliveryTimeLocal,
    weekdays_only: weekdaysOnly,
    status: initialStatus,
    double_opt_in_confirmed_at: verifiedNow ? now : null,
    manage_token: generateToken(),
    created_at: now,
    updated_at: now,
  };
  db.subscribers.push(created);
  writeLocalDb(db);
  return { subscriber: created, isNew: true };
}

/**
 * Called automatically when a user completes Better Auth email OTP or magic link sign-in.
 * Links their Better Auth user_id to their subscriber row and completes double opt-in.
 */
export async function confirmDoubleOptInForAuthUser(params: {
  authUserId: string;
  email: string;
  name?: string | null;
}): Promise<SubscriberRecord | null> {
  const email = params.email.trim().toLowerCase();
  if (!email) return null;
  const suppressed = await isEmailSuppressed(email);

  if (HAS_POSTGRES) {
    await ensureSchema();
    const p = getDbPool();
    const res = await p.query<SubscriberRecord>(
      `UPDATE subscribers
       SET auth_user_id = $1,
           double_opt_in_confirmed_at = COALESCE(double_opt_in_confirmed_at, NOW()),
           status = CASE
             WHEN $2::boolean THEN 'suppressed'
             WHEN status = 'pending' THEN 'active'
             ELSE status
           END,
           updated_at = NOW()
       WHERE email = $3
       RETURNING *`,
      [params.authUserId, suppressed, email]
    );
    return res.rows[0] || null;
  }

  const db = readLocalDb();
  const idx = db.subscribers.findIndex((s) => s.email === email);
  if (idx < 0) return null;
  const now = new Date().toISOString();
  const prev = db.subscribers[idx];
  db.subscribers[idx] = {
    ...prev,
    auth_user_id: params.authUserId,
    double_opt_in_confirmed_at: prev.double_opt_in_confirmed_at || now,
    status: suppressed ? "suppressed" : prev.status === "pending" ? "active" : prev.status,
    updated_at: now,
  };
  writeLocalDb(db);
  return db.subscribers[idx];
}

export async function getSubscriberByAuthUser(
  authUserId: string,
  email?: string | null
): Promise<SubscriberRecord | null> {
  if (!authUserId && !email) return null;
  const cleanEmail = (email || "").trim().toLowerCase();
  if (HAS_POSTGRES) {
    await ensureSchema();
    const res = await getDbPool().query<SubscriberRecord>(
      `SELECT * FROM subscribers
       WHERE auth_user_id = $1 OR ($2 <> '' AND email = $2)
       ORDER BY (auth_user_id = $1) DESC
       LIMIT 1`,
      [authUserId, cleanEmail]
    );
    return res.rows[0] || null;
  }
  const db = readLocalDb();
  return (
    db.subscribers.find((s) => s.auth_user_id === authUserId) ||
    (cleanEmail ? db.subscribers.find((s) => s.email === cleanEmail) : null) ||
    null
  );
}

export async function getSubscriberById(id: string): Promise<SubscriberRecord | null> {
  if (!id) return null;
  if (HAS_POSTGRES) {
    await ensureSchema();
    const res = await getDbPool().query<SubscriberRecord>(
      `SELECT * FROM subscribers WHERE id = $1`,
      [id]
    );
    return res.rows[0] || null;
  }
  const db = readLocalDb();
  return db.subscribers.find((s) => s.id === id) || null;
}

export async function getSubscriberByToken(token: string): Promise<SubscriberRecord | null> {
  if (!token) return null;
  if (HAS_POSTGRES) {
    await ensureSchema();
    const res = await getDbPool().query<SubscriberRecord>(
      `SELECT * FROM subscribers WHERE manage_token = $1`,
      [token]
    );
    return res.rows[0] || null;
  }
  const db = readLocalDb();
  return db.subscribers.find((s) => s.manage_token === token) || null;
}

export async function getSubscriberByEmail(email: string): Promise<SubscriberRecord | null> {
  const clean = email.trim().toLowerCase();
  if (!clean) return null;
  if (HAS_POSTGRES) {
    await ensureSchema();
    const res = await getDbPool().query<SubscriberRecord>(
      `SELECT * FROM subscribers WHERE email = $1`,
      [clean]
    );
    return res.rows[0] || null;
  }
  const db = readLocalDb();
  return db.subscribers.find((s) => s.email === clean) || null;
}

export async function updateSubscriberById(
  id: string,
  updates: {
    status?: SubscriberStatus;
    profile_json?: NewsletterProfile;
  }
): Promise<SubscriberRecord | null> {
  const existing = await getSubscriberById(id);
  if (!existing) return null;

  const nextProfile = updates.profile_json
    ? normalizeProfile(updates.profile_json)
    : existing.profile_json;
  const nextName = nextProfile.user.name || existing.name;
  const nextTitle = nextProfile.newsletter_title || existing.newsletter_title;
  const nextTimezone = resolveTimezone(nextProfile);
  const nextDeliveryTime = resolveDeliveryTimeLocal(nextProfile);
  const nextWeekdaysOnly = Boolean(nextProfile.delivery?.weekdays_only ?? existing.weekdays_only);
  const nextPrefHash = computePreferenceHash(nextProfile);

  // Prevent un-suppressing a hard-bounced / spam-complained address accidentally
  let nextStatus: SubscriberStatus = updates.status || existing.status;
  if (existing.status === "suppressed" && nextStatus === "active") {
    const stillSuppressed = await isEmailSuppressed(existing.email);
    if (stillSuppressed) {
      nextStatus = "suppressed";
    }
  }
  // Never activate without double opt-in confirmation
  if (nextStatus === "active" && !existing.double_opt_in_confirmed_at) {
    nextStatus = "pending";
  }

  if (HAS_POSTGRES) {
    await ensureSchema();
    const res = await getDbPool().query<SubscriberRecord>(
      `UPDATE subscribers
       SET status = $1,
           name = $2,
           newsletter_title = $3,
           profile_json = $4::jsonb,
           preference_hash = $5,
           timezone = $6,
           delivery_time_local = $7,
           weekdays_only = $8,
           updated_at = NOW()
       WHERE id = $9
       RETURNING *`,
      [
        nextStatus,
        nextName,
        nextTitle,
        JSON.stringify(nextProfile),
        nextPrefHash,
        nextTimezone,
        nextDeliveryTime,
        nextWeekdaysOnly,
        id,
      ]
    );
    return res.rows[0] || null;
  }

  const db = readLocalDb();
  const idx = db.subscribers.findIndex((s) => s.id === id);
  if (idx < 0) return null;
  db.subscribers[idx] = {
    ...db.subscribers[idx],
    status: nextStatus,
    name: nextName,
    newsletter_title: nextTitle,
    profile_json: nextProfile,
    preference_hash: nextPrefHash,
    timezone: nextTimezone,
    delivery_time_local: nextDeliveryTime,
    weekdays_only: nextWeekdaysOnly,
    updated_at: new Date().toISOString(),
  };
  writeLocalDb(db);
  return db.subscribers[idx];
}

export async function updateSubscriberByToken(
  token: string,
  updates: {
    status?: SubscriberStatus;
    profile_json?: NewsletterProfile;
  }
): Promise<SubscriberRecord | null> {
  const existing = await getSubscriberByToken(token);
  if (!existing) return null;
  return updateSubscriberById(existing.id, updates);
}

// ---------------------------------------------------------------------------
// Suppression List & Webhook Handling
// ---------------------------------------------------------------------------

export async function isEmailSuppressed(email: string): Promise<boolean> {
  const clean = email.trim().toLowerCase();
  if (!clean) return false;
  if (HAS_POSTGRES) {
    await ensureSchema();
    const res = await getDbPool().query<{ email: string }>(
      `SELECT email FROM email_suppressions WHERE email = $1`,
      [clean]
    );
    return res.rows.length > 0;
  }
  const db = readLocalDb();
  return Boolean(db.suppressions[clean]);
}

export async function suppressEmailAddress(params: {
  email: string;
  reason:
    | "hard_bounce"
    | "soft_bounce_threshold"
    | "spam"
    | "unsubscribed"
    | "blocked"
    | "invalid_email"
    | "manual";
  source: "brevo_webhook" | "one_click_unsubscribe" | "dashboard" | "admin";
  eventPayload?: Record<string, unknown>;
}): Promise<void> {
  const clean = params.email.trim().toLowerCase();
  if (!clean) return;
  const subStatus: SubscriberStatus =
    params.reason === "unsubscribed" ? "unsubscribed" : "suppressed";

  if (HAS_POSTGRES) {
    await ensureSchema();
    const p = getDbPool();
    await p.query(
      `INSERT INTO email_suppressions (email, reason, source, event_payload, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, NOW())
       ON CONFLICT (email) DO UPDATE
       SET reason = EXCLUDED.reason,
           source = EXCLUDED.source,
           event_payload = COALESCE(EXCLUDED.event_payload, email_suppressions.event_payload),
           updated_at = NOW()`,
      [clean, params.reason, params.source, JSON.stringify(params.eventPayload || {})]
    );
    await p.query(
      `UPDATE subscribers
       SET status = $1,
           suppressed_at = NOW(),
           suppressed_reason = $2,
           updated_at = NOW()
       WHERE email = $3`,
      [subStatus, params.reason, clean]
    );
    return;
  }

  const db = readLocalDb();
  const now = new Date().toISOString();
  db.suppressions[clean] = {
    reason: params.reason,
    source: params.source,
    soft_bounce_count: db.suppressions[clean]?.soft_bounce_count || 0,
    updated_at: now,
  };
  for (const sub of db.subscribers) {
    if (sub.email === clean) {
      sub.status = subStatus;
      sub.suppressed_at = now;
      sub.suppressed_reason = params.reason;
      sub.updated_at = now;
    }
  }
  writeLocalDb(db);
}

/**
 * Increment soft-bounce counter; automatically suppress after 3 soft bounces.
 */
export async function recordSoftBounce(
  email: string,
  eventPayload?: Record<string, unknown>,
  threshold = 3
): Promise<{ softBounceCount: number; suppressed: boolean }> {
  const clean = email.trim().toLowerCase();
  if (!clean) return { softBounceCount: 0, suppressed: false };

  if (HAS_POSTGRES) {
    await ensureSchema();
    const p = getDbPool();
    // Track soft bounces in email_send_log count or email_suppressions
    const recent = await p.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM email_send_log
       WHERE user_email = $1
         AND last_error ILIKE '%soft_bounce%'
         AND created_at >= NOW() - INTERVAL '14 days'`,
      [clean]
    );
    const count = Number(recent.rows[0]?.cnt || 0) + 1;
    if (count >= threshold) {
      await suppressEmailAddress({
        email: clean,
        reason: "soft_bounce_threshold",
        source: "brevo_webhook",
        eventPayload: { ...(eventPayload || {}), soft_bounce_count: count },
      });
      return { softBounceCount: count, suppressed: true };
    }
    return { softBounceCount: count, suppressed: false };
  }

  const db = readLocalDb();
  const current = db.suppressions[clean]?.soft_bounce_count || 0;
  const next = current + 1;
  if (next >= threshold) {
    await suppressEmailAddress({
      email: clean,
      reason: "soft_bounce_threshold",
      source: "brevo_webhook",
      eventPayload,
    });
    return { softBounceCount: next, suppressed: true };
  }
  return { softBounceCount: next, suppressed: false };
}

// ---------------------------------------------------------------------------
// Daily Brevo Quota Counter & Idempotent Send Log
// ---------------------------------------------------------------------------

export interface DailyQuotaStatus {
  usageDate: string;
  authSent: number;
  newsletterSent: number;
  otherSent: number;
  totalSent: number;
  dailyCap: number;
  authReserve: number;
  remainingTotal: number;
  remainingForNewsletters: number;
}

export function getBrevoCapConfig(): { dailyCap: number; authReserve: number } {
  const dailyCap = Math.max(10, Number(process.env.BREVO_DAILY_CAP || 295));
  const authReserve = Math.max(0, Number(process.env.BREVO_AUTH_RESERVE || 40));
  return { dailyCap, authReserve };
}

export async function getDailyEmailQuotaStatus(): Promise<DailyQuotaStatus> {
  const usageDate = new Date().toISOString().slice(0, 10); // UTC date
  const { dailyCap, authReserve } = getBrevoCapConfig();

  if (HAS_POSTGRES) {
    await ensureSchema();
    const res = await getDbPool().query<{
      auth_sent: number;
      newsletter_sent: number;
      other_sent: number;
    }>(`SELECT auth_sent, newsletter_sent, other_sent FROM email_daily_usage WHERE usage_date = $1`, [
      usageDate,
    ]);
    const row = res.rows[0] || { auth_sent: 0, newsletter_sent: 0, other_sent: 0 };
    const total = row.auth_sent + row.newsletter_sent + row.other_sent;
    const newsletterCap = Math.max(0, dailyCap - authReserve);
    return {
      usageDate,
      authSent: row.auth_sent,
      newsletterSent: row.newsletter_sent,
      otherSent: row.other_sent,
      totalSent: total,
      dailyCap,
      authReserve,
      remainingTotal: Math.max(0, dailyCap - total),
      remainingForNewsletters: Math.max(0, Math.min(dailyCap - total, newsletterCap - row.newsletter_sent)),
    };
  }

  const db = readLocalDb();
  const row = db.daily_usage[usageDate] || { auth_sent: 0, newsletter_sent: 0, other_sent: 0 };
  const total = row.auth_sent + row.newsletter_sent + row.other_sent;
  const newsletterCap = Math.max(0, dailyCap - authReserve);
  return {
    usageDate,
    authSent: row.auth_sent,
    newsletterSent: row.newsletter_sent,
    otherSent: row.other_sent,
    totalSent: total,
    dailyCap,
    authReserve,
    remainingTotal: Math.max(0, dailyCap - total),
    remainingForNewsletters: Math.max(0, Math.min(dailyCap - total, newsletterCap - row.newsletter_sent)),
  };
}

/**
 * Atomically reserves 1 send slot against the daily Brevo free-tier cap.
 * Auth emails (OTP / magic link / double opt-in) can consume up to `dailyCap`.
 * Newsletters/samples stop at `dailyCap - authReserve` so logins never break.
 */
export async function reserveDailyEmailSlot(
  category: "auth" | "newsletter" | "other"
): Promise<{ allowed: boolean; status: DailyQuotaStatus }> {
  const usageDate = new Date().toISOString().slice(0, 10);
  const { dailyCap, authReserve } = getBrevoCapConfig();
  const newsletterCap = Math.max(0, dailyCap - authReserve);

  if (HAS_POSTGRES) {
    await ensureSchema();
    const p = getDbPool();
    await p.query(
      `INSERT INTO email_daily_usage (usage_date, auth_sent, newsletter_sent, other_sent)
       VALUES ($1, 0, 0, 0)
       ON CONFLICT (usage_date) DO NOTHING`,
      [usageDate]
    );

    const col =
      category === "auth"
        ? "auth_sent"
        : category === "newsletter"
          ? "newsletter_sent"
          : "other_sent";

    const condition =
      category === "auth"
        ? `(auth_sent + newsletter_sent + other_sent) < $2`
        : `(auth_sent + newsletter_sent + other_sent) < $2 AND (newsletter_sent + other_sent) < $3`;

    const args = category === "auth" ? [usageDate, dailyCap] : [usageDate, dailyCap, newsletterCap];
    const res = await p.query(
      `UPDATE email_daily_usage
       SET ${col} = ${col} + 1, updated_at = NOW()
       WHERE usage_date = $1 AND ${condition}
       RETURNING usage_date`,
      args
    );
    const status = await getDailyEmailQuotaStatus();
    return { allowed: res.rows.length > 0, status };
  }

  const db = readLocalDb();
  const row = db.daily_usage[usageDate] || { auth_sent: 0, newsletter_sent: 0, other_sent: 0 };
  const total = row.auth_sent + row.newsletter_sent + row.other_sent;
  const allowed =
    category === "auth"
      ? total < dailyCap
      : total < dailyCap && row.newsletter_sent + row.other_sent < newsletterCap;
  if (allowed) {
    if (category === "auth") row.auth_sent += 1;
    else if (category === "newsletter") row.newsletter_sent += 1;
    else row.other_sent += 1;
    db.daily_usage[usageDate] = row;
    writeLocalDb(db);
  }
  const status = await getDailyEmailQuotaStatus();
  return { allowed, status };
}

export async function releaseDailyEmailSlot(
  category: "auth" | "newsletter" | "other"
): Promise<void> {
  const usageDate = new Date().toISOString().slice(0, 10);
  if (HAS_POSTGRES) {
    await ensureSchema();
    const col =
      category === "auth"
        ? "auth_sent"
        : category === "newsletter"
          ? "newsletter_sent"
          : "other_sent";
    await getDbPool().query(
      `UPDATE email_daily_usage
       SET ${col} = GREATEST(0, ${col} - 1), updated_at = NOW()
       WHERE usage_date = $1`,
      [usageDate]
    );
    return;
  }
  const db = readLocalDb();
  const row = db.daily_usage[usageDate];
  if (!row) return;
  if (category === "auth") row.auth_sent = Math.max(0, row.auth_sent - 1);
  else if (category === "newsletter") row.newsletter_sent = Math.max(0, row.newsletter_sent - 1);
  else row.other_sent = Math.max(0, row.other_sent - 1);
  writeLocalDb(db);
}

/**
 * Claim an idempotency key in `email_send_log`.
 * If the key was already `'sent'`, returns `{ alreadySent: true }` so we NEVER double-send.
 */
export async function claimSendLogEntry(params: {
  subscriberId?: string | null;
  email: string;
  emailType: EmailType;
  editionDate?: string | null;
  idempotencyKey: string;
}): Promise<{ alreadySent: boolean; logId: string; existingMessageId?: string | null }> {
  const cleanEmail = params.email.trim().toLowerCase();

  if (HAS_POSTGRES) {
    await ensureSchema();
    const p = getDbPool();
    const existing = await p.query<EmailSendLogRecord>(
      `SELECT * FROM email_send_log WHERE idempotency_key = $1`,
      [params.idempotencyKey]
    );
    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      if (row.status === "sent") {
        return {
          alreadySent: true,
          logId: row.id,
          existingMessageId: row.provider_message_id,
        };
      }
      await p.query(
        `UPDATE email_send_log
         SET status = 'sending', attempts = attempts + 1, updated_at = NOW()
         WHERE id = $1`,
        [row.id]
      );
      return { alreadySent: false, logId: row.id };
    }

    const inserted = await p.query<{ id: string }>(
      `INSERT INTO email_send_log (
         subscriber_id, user_email, email_type, edition_date,
         idempotency_key, status, provider, attempts
       )
       VALUES ($1, $2, $3, $4, $5, 'sending', 'brevo', 1)
       RETURNING id`,
      [
        params.subscriberId || null,
        cleanEmail,
        params.emailType,
        params.editionDate || null,
        params.idempotencyKey,
      ]
    );
    return { alreadySent: false, logId: inserted.rows[0].id };
  }

  const db = readLocalDb();
  const existing = db.send_log.find((l) => l.idempotency_key === params.idempotencyKey);
  if (existing) {
    if (existing.status === "sent") {
      return {
        alreadySent: true,
        logId: existing.id,
        existingMessageId: existing.provider_message_id,
      };
    }
    existing.status = "sending";
    existing.attempts += 1;
    existing.updated_at = new Date().toISOString();
    writeLocalDb(db);
    return { alreadySent: false, logId: existing.id };
  }

  const now = new Date().toISOString();
  const entry: EmailSendLogRecord = {
    id: crypto.randomUUID(),
    subscriber_id: params.subscriberId || null,
    user_email: cleanEmail,
    email_type: params.emailType,
    edition_date: params.editionDate || null,
    idempotency_key: params.idempotencyKey,
    status: "sending",
    provider: "brevo",
    provider_message_id: null,
    attempts: 1,
    last_error: null,
    created_at: now,
    updated_at: now,
  };
  db.send_log.unshift(entry);
  db.send_log = db.send_log.slice(0, 200);
  writeLocalDb(db);
  return { alreadySent: false, logId: entry.id };
}

export async function finalizeSendLogEntry(params: {
  logId: string;
  status: "sent" | "failed" | "deferred_cap" | "suppressed";
  providerMessageId?: string | null;
  error?: string | null;
}): Promise<void> {
  if (HAS_POSTGRES) {
    await ensureSchema();
    await getDbPool().query(
      `UPDATE email_send_log
       SET status = $1,
           provider_message_id = COALESCE($2, provider_message_id),
           last_error = $3,
           updated_at = NOW()
       WHERE id = $4`,
      [
        params.status,
        params.providerMessageId || null,
        params.error ? params.error.slice(0, 1000) : null,
        params.logId,
      ]
    );
    return;
  }

  const db = readLocalDb();
  const entry = db.send_log.find((l) => l.id === params.logId);
  if (entry) {
    entry.status = params.status;
    if (params.providerMessageId) entry.provider_message_id = params.providerMessageId;
    entry.last_error = params.error || null;
    entry.updated_at = new Date().toISOString();
    writeLocalDb(db);
  }
}

// ---------------------------------------------------------------------------
// Timezone-Aware Due Subscribers Query (for Frequent Free Cron)
// ---------------------------------------------------------------------------

export interface DueSubscriberInfo {
  subscriber: SubscriberRecord;
  localDate: string; // YYYY-MM-DD in subscriber's timezone
  localTime: string; // HH:MM in subscriber's timezone
  hasStoredRetryHtml: boolean;
}

function getLocalParts(now: Date, timeZone: string): {
  localDate: string;
  localTime: string;
  hour: number;
  minute: number;
  dayOfWeek: number; // 0=Sun .. 6=Sat
} {
  let tz = timeZone || "America/New_York";
  try {
    Intl.DateTimeFormat("en-US", { timeZone: tz }).format(now);
  } catch {
    tz = "America/New_York";
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  }).formatToParts(now);

  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  const wdMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const hour = Number(map.hour === "24" ? "0" : map.hour || "0");
  const minute = Number(map.minute || "0");
  return {
    localDate: `${map.year}-${map.month}-${map.day}`,
    localTime: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    hour,
    minute,
    dayOfWeek: wdMap[map.weekday || "Mon"] ?? 1,
  };
}

/**
 * Returns verified, active, non-suppressed subscribers whose local delivery time
 * has arrived (within a 2-hour catch-up window) and who have NOT yet been sent
 * today's local edition.
 */
export async function listDueSubscribers(now = new Date()): Promise<DueSubscriberInfo[]> {
  let candidates: SubscriberRecord[] = [];
  const sentKeys = new Set<string>();
  const storedRetryKeys = new Set<string>();

  if (HAS_POSTGRES) {
    await ensureSchema();
    const p = getDbPool();
    const subRes = await p.query<SubscriberRecord>(
      `SELECT s.*
       FROM subscribers s
       LEFT JOIN email_suppressions es ON es.email = s.email
       WHERE s.status = 'active'
         AND s.double_opt_in_confirmed_at IS NOT NULL
         AND es.email IS NULL
       ORDER BY s.created_at ASC`
    );
    candidates = subRes.rows;

    if (candidates.length === 0) return [];

    // Fetch recent sent logs (last 3 days covers all UTC-12..UTC+14 offsets)
    const sentRes = await p.query<{ idempotency_key: string }>(
      `SELECT idempotency_key
       FROM email_send_log
       WHERE email_type = 'newsletter'
         AND status = 'sent'
         AND created_at >= NOW() - INTERVAL '3 days'`
    );
    for (const r of sentRes.rows) sentKeys.add(r.idempotency_key);

    // Check if any subscriber already has generated HTML stored from a failed/deferred send
    const retryRes = await p.query<{ subscriber_id: string; edition_date: string }>(
      `SELECT subscriber_id, edition_date::text AS edition_date
       FROM digest_runs
       WHERE html_content IS NOT NULL
         AND fact_check_passed = TRUE
         AND status IN ('generated', 'failed', 'deferred_cap')
         AND edition_date >= CURRENT_DATE - 2`
    );
    for (const r of retryRes.rows) {
      storedRetryKeys.add(`${r.subscriber_id}:${r.edition_date}`);
    }
  } else {
    const db = readLocalDb();
    candidates = db.subscribers.filter(
      (s) =>
        s.status === "active" &&
        Boolean(s.double_opt_in_confirmed_at) &&
        !db.suppressions[s.email]
    );
    for (const l of db.send_log) {
      if (l.email_type === "newsletter" && l.status === "sent") {
        sentKeys.add(l.idempotency_key);
      }
    }
  }

  const due: DueSubscriberInfo[] = [];
  for (const sub of candidates) {
    const { localDate, localTime, hour, minute, dayOfWeek } = getLocalParts(now, sub.timezone);

    // Respect weekdays_only in subscriber's own timezone
    if (sub.weekdays_only && (dayOfWeek === 0 || dayOfWeek === 6)) {
      continue;
    }

    const idemKey = `newsletter:${sub.id}:${localDate}`;
    if (sentKeys.has(idemKey)) {
      continue;
    }

    // Parse target delivery_time_local (HH:MM)
    const [th, tm] = (sub.delivery_time_local || "08:00").split(":").map(Number);
    const targetMinutes = (th || 8) * 60 + (tm || 0);
    const currentMinutes = hour * 60 + minute;

    // Due if local time >= target time and within a 12-hour catch-up window
    // (ensures upstream cron hiccups never silently drop a subscriber's day)
    const diff = currentMinutes - targetMinutes;
    if (diff >= 0 && diff <= 720) {
      due.push({
        subscriber: sub,
        localDate,
        localTime,
        hasStoredRetryHtml: storedRetryKeys.has(`${sub.id}:${localDate}`),
      });
    }
  }

  return due;
}

export async function listActiveSubscribersCount(): Promise<number> {
  if (HAS_POSTGRES) {
    await ensureSchema();
    const res = await getDbPool().query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM subscribers s
       LEFT JOIN email_suppressions es ON es.email = s.email
       WHERE s.status = 'active'
         AND s.double_opt_in_confirmed_at IS NOT NULL
         AND es.email IS NULL`
    );
    return Number(res.rows[0]?.count || 0);
  }
  const db = readLocalDb();
  return db.subscribers.filter(
    (s) => s.status === "active" && Boolean(s.double_opt_in_confirmed_at) && !db.suppressions[s.email]
  ).length;
}

// ---------------------------------------------------------------------------
// Digest Runs & Saved Stories
// ---------------------------------------------------------------------------

export async function listDigestRunsForSubscriber(
  subscriberId: string,
  limit = 14
): Promise<DigestRunRecord[]> {
  if (HAS_POSTGRES) {
    await ensureSchema();
    const res = await getDbPool().query<DigestRunRecord>(
      `SELECT * FROM digest_runs WHERE subscriber_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [subscriberId, limit]
    );
    return res.rows;
  }
  const db = readLocalDb();
  return db.digest_runs.filter((r) => r.subscriber_id === subscriberId).slice(0, limit);
}

export async function recordDigestRun(run: {
  subscriber_id: string;
  edition_date?: string;
  preference_hash?: string | null;
  status: string;
  subject: string;
  html_content?: string | null;
  word_count?: number;
  fact_check_passed?: boolean;
  provider_message_id?: string | null;
  resend_email_id?: string | null;
  error_message?: string | null;
}): Promise<void> {
  const editionDate = run.edition_date || new Date().toISOString().slice(0, 10);
  const msgId = run.provider_message_id ?? run.resend_email_id ?? null;

  if (HAS_POSTGRES) {
    await ensureSchema();
    await getDbPool().query(
      `INSERT INTO digest_runs (
         subscriber_id, edition_date, preference_hash, status, subject,
         html_content, word_count, fact_check_passed,
         provider_message_id, resend_email_id, error_message, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
       ON CONFLICT (subscriber_id, edition_date) DO UPDATE
       SET status = EXCLUDED.status,
           subject = EXCLUDED.subject,
           html_content = COALESCE(EXCLUDED.html_content, digest_runs.html_content),
           word_count = GREATEST(EXCLUDED.word_count, digest_runs.word_count),
           fact_check_passed = EXCLUDED.fact_check_passed OR digest_runs.fact_check_passed,
           provider_message_id = COALESCE(EXCLUDED.provider_message_id, digest_runs.provider_message_id),
           resend_email_id = COALESCE(EXCLUDED.resend_email_id, digest_runs.resend_email_id),
           error_message = EXCLUDED.error_message,
           updated_at = NOW()`,
      [
        run.subscriber_id,
        editionDate,
        run.preference_hash ?? null,
        run.status,
        run.subject,
        run.html_content ?? null,
        run.word_count ?? 0,
        run.fact_check_passed ?? false,
        msgId,
        msgId,
        run.error_message ?? null,
      ]
    );
    return;
  }

  const db = readLocalDb();
  const now = new Date().toISOString();
  db.digest_runs.unshift({
    id: crypto.randomUUID(),
    subscriber_id: run.subscriber_id,
    edition_date: editionDate,
    preference_hash: run.preference_hash ?? null,
    status: run.status,
    subject: run.subject,
    html_content: run.html_content ?? null,
    word_count: run.word_count ?? 0,
    fact_check_passed: run.fact_check_passed ?? false,
    provider_message_id: msgId,
    resend_email_id: msgId,
    error_message: run.error_message ?? null,
    created_at: now,
    updated_at: now,
  });
  db.digest_runs = db.digest_runs.slice(0, 50);
  writeLocalDb(db);
}

export async function listSavedStories(subscriberId: string): Promise<StoryItem[]> {
  if (HAS_POSTGRES) {
    await ensureSchema();
    const res = await getDbPool().query<{ story_json: StoryItem }>(
      `SELECT story_json FROM saved_stories WHERE subscriber_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [subscriberId]
    );
    return res.rows.map((r) => r.story_json);
  }
  const db = readLocalDb();
  return db.saved_stories[subscriberId] || [];
}

export async function toggleSavedStory(
  subscriberId: string,
  story: StoryItem
): Promise<{ saved: boolean; stories: StoryItem[] }> {
  if (HAS_POSTGRES) {
    await ensureSchema();
    const p = getDbPool();
    const del = await p.query(
      `DELETE FROM saved_stories WHERE subscriber_id = $1 AND story_id = $2 RETURNING id`,
      [subscriberId, story.id]
    );
    if (del.rows.length > 0) {
      return { saved: false, stories: await listSavedStories(subscriberId) };
    }
    await p.query(
      `INSERT INTO saved_stories (subscriber_id, story_id, story_json)
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (subscriber_id, story_id) DO NOTHING`,
      [subscriberId, story.id, JSON.stringify(story)]
    );
    return { saved: true, stories: await listSavedStories(subscriberId) };
  }

  const db = readLocalDb();
  const list = db.saved_stories[subscriberId] || [];
  const exists = list.some((s) => s.id === story.id);
  const next = exists ? list.filter((s) => s.id !== story.id) : [story, ...list].slice(0, 50);
  db.saved_stories[subscriberId] = next;
  writeLocalDb(db);
  return { saved: !exists, stories: next };
}

export interface StoredStoryEnrichment {
  cache_key: string;
  keep: boolean;
  quality_score: number;
  clean_summary: string | null;
  insight: string | null;
  updated_at: string;
}

export async function getStoryEnrichmentsFromDb(
  cacheKeys: string[],
  maxAgeHours = 6
): Promise<Map<string, StoredStoryEnrichment>> {
  const out = new Map<string, StoredStoryEnrichment>();
  if (!HAS_POSTGRES || cacheKeys.length === 0) return out;
  try {
    await ensureSchema();
    const res = await getDbPool().query<StoredStoryEnrichment>(
      `SELECT cache_key, keep, quality_score, clean_summary, insight, updated_at
       FROM story_enrichment_cache
       WHERE cache_key = ANY($1::text[])
         AND updated_at >= NOW() - ($2::text || ' hours')::interval`,
      [cacheKeys, String(maxAgeHours)]
    );
    for (const row of res.rows) {
      out.set(row.cache_key, row);
    }
  } catch {
    // Non-fatal cache miss
  }
  return out;
}

export async function upsertStoryEnrichmentsToDb(
  entries: Array<{
    cacheKey: string;
    keep: boolean;
    qualityScore: number;
    cleanSummary?: string;
    insight?: string;
  }>
): Promise<void> {
  if (!HAS_POSTGRES || entries.length === 0) return;
  try {
    await ensureSchema();
    const p = getDbPool();
    for (const e of entries) {
      await p.query(
        `INSERT INTO story_enrichment_cache (cache_key, keep, quality_score, clean_summary, insight, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT (cache_key) DO UPDATE SET
           keep = EXCLUDED.keep,
           quality_score = EXCLUDED.quality_score,
           clean_summary = EXCLUDED.clean_summary,
           insight = EXCLUDED.insight,
           updated_at = NOW()`,
        [e.cacheKey, e.keep, e.qualityScore, e.cleanSummary || null, e.insight || null]
      );
    }
  } catch {
    // Non-fatal cache write error
  }
}

export async function getDigestChartFromDb(
  id: string
): Promise<{ mimeType: string; data: Buffer } | null> {
  if (!HAS_POSTGRES) return null;
  const cleanId = id.replace(/\.png$/i, "").trim().toLowerCase();
  if (!/^[a-f0-9]{12,64}$/.test(cleanId)) return null;
  try {
    await ensureSchema();
    const res = await getDbPool().query<{ mime_type: string; data: Buffer }>(
      `SELECT mime_type, data FROM digest_charts WHERE id = $1 LIMIT 1`,
      [cleanId]
    );
    const row = res.rows[0];
    if (!row || !row.data) return null;
    return {
      mimeType: row.mime_type || "image/png",
      data: Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data),
    };
  } catch {
    return null;
  }
}
