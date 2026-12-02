import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import type { DigestRunRecord, NewsletterProfile, SubscriberRecord } from "./types";
import { normalizeProfile } from "./catalog";

const DATABASE_URL = (process.env.DATABASE_URL || "").trim();
const HAS_POSTGRES =
  DATABASE_URL.startsWith("postgres://") || DATABASE_URL.startsWith("postgresql://");

let pool: Pool | null = null;
let schemaReady = false;

function getPool(): Pool {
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

async function ensureSchema(): Promise<void> {
  if (!HAS_POSTGRES || schemaReady) return;
  const client = getPool();
  await client.query(`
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
  `);
  schemaReady = true;
}

// ---------------------------------------------------------------------------
// Local JSON fallback (only used when DATABASE_URL is unset during local dev)
// ---------------------------------------------------------------------------

interface LocalDbFile {
  subscribers: SubscriberRecord[];
  digest_runs: DigestRunRecord[];
}

function localDbPath(): string {
  return path.join(process.cwd(), "data", "local_db.json");
}

function readLocalDb(): LocalDbFile {
  const p = localDbPath();
  if (!fs.existsSync(p)) {
    return { subscribers: [], digest_runs: [] };
  }
  try {
    return JSON.parse(fs.readFileSync(p, "utf-8")) as LocalDbFile;
  } catch {
    return { subscribers: [], digest_runs: [] };
  }
}

function writeLocalDb(db: LocalDbFile): void {
  const p = localDbPath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(db, null, 2), "utf-8");
}

// ---------------------------------------------------------------------------
// Public DB API
// ---------------------------------------------------------------------------

export function getStorageMode(): "postgres" | "local-json" {
  return HAS_POSTGRES ? "postgres" : "local-json";
}

function generateToken(): string {
  return crypto.randomBytes(20).toString("hex");
}

export async function upsertSubscriber(
  rawProfile: NewsletterProfile
): Promise<{ subscriber: SubscriberRecord; isNew: boolean }> {
  const profile = normalizeProfile(rawProfile);
  const email = profile.user.email.trim().toLowerCase();
  if (!email || !email.includes("@")) {
    throw new Error("A valid email address is required.");
  }
  const name = profile.user.name.trim() || email.split("@")[0];
  profile.user.email = email;
  profile.user.name = name;
  const title = (profile.newsletter_title || `${name}'s Daily Briefing`).trim();
  profile.newsletter_title = title;

  if (HAS_POSTGRES) {
    await ensureSchema();
    const p = getPool();
    const existing = await p.query<SubscriberRecord>(
      `SELECT * FROM subscribers WHERE email = $1`,
      [email]
    );
    if (existing.rows.length > 0) {
      const updated = await p.query<SubscriberRecord>(
        `UPDATE subscribers
         SET name = $1, newsletter_title = $2, profile_json = $3::jsonb,
             status = 'active', updated_at = NOW()
         WHERE email = $4
         RETURNING *`,
        [name, title, JSON.stringify(profile), email]
      );
      return { subscriber: updated.rows[0], isNew: false };
    }

    const token = generateToken();
    const inserted = await p.query<SubscriberRecord>(
      `INSERT INTO subscribers (email, name, newsletter_title, profile_json, status, manage_token)
       VALUES ($1, $2, $3, $4::jsonb, 'active', $5)
       RETURNING *`,
      [email, name, title, JSON.stringify(profile), token]
    );
    return { subscriber: inserted.rows[0], isNew: true };
  }

  // Local dev fallback
  const db = readLocalDb();
  const now = new Date().toISOString();
  const idx = db.subscribers.findIndex((s) => s.email === email);
  if (idx >= 0) {
    const updated: SubscriberRecord = {
      ...db.subscribers[idx],
      name,
      newsletter_title: title,
      profile_json: profile,
      status: "active",
      updated_at: now,
    };
    db.subscribers[idx] = updated;
    writeLocalDb(db);
    return { subscriber: updated, isNew: false };
  }

  const created: SubscriberRecord = {
    id: crypto.randomUUID(),
    email,
    name,
    newsletter_title: title,
    profile_json: profile,
    status: "active",
    manage_token: generateToken(),
    created_at: now,
    updated_at: now,
  };
  db.subscribers.push(created);
  writeLocalDb(db);
  return { subscriber: created, isNew: true };
}

export async function getSubscriberByToken(token: string): Promise<SubscriberRecord | null> {
  if (!token) return null;
  if (HAS_POSTGRES) {
    await ensureSchema();
    const res = await getPool().query<SubscriberRecord>(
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
    const res = await getPool().query<SubscriberRecord>(
      `SELECT * FROM subscribers WHERE email = $1`,
      [clean]
    );
    return res.rows[0] || null;
  }
  const db = readLocalDb();
  return db.subscribers.find((s) => s.email === clean) || null;
}

export async function updateSubscriberByToken(
  token: string,
  updates: {
    status?: "active" | "paused" | "unsubscribed";
    profile_json?: NewsletterProfile;
  }
): Promise<SubscriberRecord | null> {
  const existing = await getSubscriberByToken(token);
  if (!existing) return null;

  const nextStatus = updates.status || existing.status;
  const nextProfile = updates.profile_json
    ? normalizeProfile(updates.profile_json)
    : existing.profile_json;
  const nextName = nextProfile.user.name || existing.name;
  const nextTitle = nextProfile.newsletter_title || existing.newsletter_title;

  if (HAS_POSTGRES) {
    await ensureSchema();
    const res = await getPool().query<SubscriberRecord>(
      `UPDATE subscribers
       SET status = $1, name = $2, newsletter_title = $3, profile_json = $4::jsonb, updated_at = NOW()
       WHERE manage_token = $5
       RETURNING *`,
      [nextStatus, nextName, nextTitle, JSON.stringify(nextProfile), token]
    );
    return res.rows[0] || null;
  }

  const db = readLocalDb();
  const idx = db.subscribers.findIndex((s) => s.manage_token === token);
  if (idx < 0) return null;
  db.subscribers[idx] = {
    ...db.subscribers[idx],
    status: nextStatus,
    name: nextName,
    newsletter_title: nextTitle,
    profile_json: nextProfile,
    updated_at: new Date().toISOString(),
  };
  writeLocalDb(db);
  return db.subscribers[idx];
}

export async function listActiveSubscribersCount(): Promise<number> {
  if (HAS_POSTGRES) {
    await ensureSchema();
    const res = await getPool().query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM subscribers WHERE status = 'active'`
    );
    return Number(res.rows[0]?.count || 0);
  }
  const db = readLocalDb();
  return db.subscribers.filter((s) => s.status === "active").length;
}

export async function listDigestRunsForSubscriber(
  subscriberId: string,
  limit = 10
): Promise<DigestRunRecord[]> {
  if (HAS_POSTGRES) {
    await ensureSchema();
    const res = await getPool().query<DigestRunRecord>(
      `SELECT * FROM digest_runs WHERE subscriber_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [subscriberId, limit]
    );
    return res.rows;
  }
  const db = readLocalDb();
  return db.digest_runs
    .filter((r) => r.subscriber_id === subscriberId)
    .slice(0, limit);
}

export async function recordDigestRun(run: {
  subscriber_id: string;
  status: string;
  subject: string;
  html_content?: string | null;
  word_count?: number;
  fact_check_passed?: boolean;
  resend_email_id?: string | null;
  error_message?: string | null;
}): Promise<void> {
  if (HAS_POSTGRES) {
    await ensureSchema();
    await getPool().query(
      `INSERT INTO digest_runs (subscriber_id, status, subject, html_content, word_count, fact_check_passed, resend_email_id, error_message)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        run.subscriber_id,
        run.status,
        run.subject,
        run.html_content ?? null,
        run.word_count ?? 0,
        run.fact_check_passed ?? false,
        run.resend_email_id ?? null,
        run.error_message ?? null,
      ]
    );
    return;
  }

  const db = readLocalDb();
  db.digest_runs.unshift({
    id: crypto.randomUUID(),
    subscriber_id: run.subscriber_id,
    status: run.status,
    subject: run.subject,
    html_content: run.html_content ?? null,
    word_count: run.word_count ?? 0,
    fact_check_passed: run.fact_check_passed ?? false,
    resend_email_id: run.resend_email_id ?? null,
    error_message: run.error_message ?? null,
    created_at: new Date().toISOString(),
  });
  db.digest_runs = db.digest_runs.slice(0, 50);
  writeLocalDb(db);
}
