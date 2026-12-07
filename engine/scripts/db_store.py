"""Postgres (Neon) + local JSON fallback storage for the multi-user newsletter engine.

Handles:
  - Loading ONLY active, double-opt-in-confirmed, non-suppressed subscribers
  - Suppression checks (`email_suppressions`)
  - Atomic Brevo daily send counter (`email_daily_usage`) with auth-login reserve
  - Idempotent send log (`email_send_log`) preventing duplicate sends per local day
  - Preference-combination digest caching (`digest_cache`) so users with matching
    preferences share ONE LLM synthesis call
  - Stored rendered HTML (`digest_runs`) saved BEFORE sending so failed/deferred
    sends retry without regenerating via LLM
  - Sent-story history & nightly retention pruning
"""

from __future__ import annotations

import hashlib
import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pytz
from dotenv import load_dotenv

ENGINE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ENGINE_ROOT.parent
load_dotenv(REPO_ROOT / ".env", override=False)
load_dotenv(ENGINE_ROOT / ".env", override=False)

NY_TZ = pytz.timezone("America/New_York")
LOCAL_DB_PATH = REPO_ROOT / "data" / "local_db.json"


def get_database_url() -> str:
    return (os.getenv("DATABASE_URL") or "").strip()


def has_postgres() -> bool:
    url = get_database_url()
    return url.startswith("postgres://") or url.startswith("postgresql://")


def _connect():
    import psycopg
    from psycopg.rows import dict_row

    return psycopg.connect(get_database_url(), row_factory=dict_row)


def _utc_today_iso() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def get_brevo_cap_config() -> tuple[int, int]:
    daily_cap = max(10, int(os.getenv("BREVO_DAILY_CAP") or "295"))
    auth_reserve = max(0, int(os.getenv("BREVO_AUTH_RESERVE") or "40"))
    return daily_cap, auth_reserve


def compute_preference_hash_from_profile(raw: dict[str, Any]) -> str:
    """Canonical preference fingerprint matching TypeScript `computePreferenceHash`."""
    topics_raw = list(raw.get("topics") or [])
    total_w = sum(max(0.0, float(t.get("weight", 0.0))) for t in topics_raw) or 1.0
    topics_norm = sorted(
        [
            {
                "name": str(t.get("name", "")).strip().lower(),
                "weight": int(round((max(0.0, float(t.get("weight", 0.0))) / total_w) * 100)),
                "focus": sorted(str(f).strip().lower() for f in (t.get("focus") or [])),
                "search_terms": sorted(str(s).strip().lower() for s in (t.get("search_terms") or [])),
            }
            for t in topics_raw
        ],
        key=lambda x: x["name"],
    )
    geo = raw.get("geography") or {}
    markets = raw.get("markets") or {}
    fmt = raw.get("format") or {}
    sports = raw.get("sports") or {}
    misc_raw = raw.get("misc_topics") or []
    canonical = {
        "topics": topics_norm,
        "geography": {
            "us": int(round(float(geo.get("us", 0.7)) * 100)),
            "global": int(round(float(geo.get("global", 0.3)) * 100)),
        },
        "markets": {
            "indexes": sorted(str(x).lower() for x in (markets.get("indexes") or [])),
            "commodities": sorted(str(x).lower() for x in (markets.get("commodities") or [])),
        },
        "sections": sorted(str(s) for s in (fmt.get("sections") or [])),
        "max_stories": int((fmt.get("stories") or {}).get("max", 5)),
        "target_read_minutes": int(fmt.get("target_read_minutes", 5)),
        "sports": {
            "teams": sorted(str(t).strip().lower() for t in (sports.get("teams") or [])),
            "include_game_recaps": bool(sports.get("include_game_recaps", False)),
            "include_team_sales": bool(sports.get("include_team_sales", False)),
        },
        "misc_topics": sorted(
            (str(m.get("name", "")) if isinstance(m, dict) else str(m)).strip().lower()
            for m in misc_raw
        ),
        "ignore": sorted(str(i).strip().lower() for i in (raw.get("ignore") or [])),
    }
    blob = json.dumps(canonical, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()[:24]


# ---------------------------------------------------------------------------
# Subscribers (Double Opt-In + Suppression Filtered)
# ---------------------------------------------------------------------------

def load_subscribers_from_db(user_id: str | None = None) -> list[dict[str, Any]]:
    """Return active, double-opt-in-confirmed, non-suppressed subscribers."""
    if has_postgres():
        with _connect() as conn:
            with conn.cursor() as cur:
                if user_id:
                    cur.execute(
                        """
                        SELECT s.id, s.email, s.name, s.newsletter_title, s.profile_json,
                               s.preference_hash, s.timezone, s.delivery_time_local,
                               s.weekdays_only, s.status, s.double_opt_in_confirmed_at,
                               s.manage_token
                        FROM subscribers s
                        LEFT JOIN email_suppressions es ON es.email = s.email
                        WHERE s.id = %s
                          AND s.status = 'active'
                          AND s.double_opt_in_confirmed_at IS NOT NULL
                          AND es.email IS NULL
                        """,
                        (user_id,),
                    )
                else:
                    cur.execute(
                        """
                        SELECT s.id, s.email, s.name, s.newsletter_title, s.profile_json,
                               s.preference_hash, s.timezone, s.delivery_time_local,
                               s.weekdays_only, s.status, s.double_opt_in_confirmed_at,
                               s.manage_token
                        FROM subscribers s
                        LEFT JOIN email_suppressions es ON es.email = s.email
                        WHERE s.status = 'active'
                          AND s.double_opt_in_confirmed_at IS NOT NULL
                          AND es.email IS NULL
                        ORDER BY s.created_at ASC
                        """
                    )
                return [dict(r) for r in cur.fetchall()]

    if LOCAL_DB_PATH.is_file():
        data = json.loads(LOCAL_DB_PATH.read_text(encoding="utf-8"))
        suppressions = data.get("suppressions") or {}
        subs = [
            s for s in data.get("subscribers", [])
            if s.get("status") == "active"
            and s.get("double_opt_in_confirmed_at")
            and s.get("email", "").lower() not in suppressions
        ]
        if user_id:
            subs = [s for s in subs if s.get("id") == user_id]
        return subs

    return []


def is_email_suppressed_db(email: str) -> bool:
    key = email.strip().lower()
    if not key:
        return False
    if has_postgres():
        with _connect() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1 FROM email_suppressions WHERE email = %s", (key,))
                return cur.fetchone() is not None
    if LOCAL_DB_PATH.is_file():
        data = json.loads(LOCAL_DB_PATH.read_text(encoding="utf-8"))
        return key in (data.get("suppressions") or {})
    return False


# ---------------------------------------------------------------------------
# Brevo Daily Quota Counter & Idempotent Send Log
# ---------------------------------------------------------------------------

def get_remaining_newsletter_quota_db() -> tuple[int, int, int]:
    """Returns (remaining_for_newsletters, total_sent, daily_cap)."""
    daily_cap, auth_reserve = get_brevo_cap_config()
    newsletter_cap = max(0, daily_cap - auth_reserve)
    today = _utc_today_iso()

    if has_postgres():
        with _connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT auth_sent, newsletter_sent, other_sent FROM email_daily_usage WHERE usage_date = %s",
                    (today,),
                )
                row = cur.fetchone()
                if not row:
                    return newsletter_cap, 0, daily_cap
                total = int(row["auth_sent"]) + int(row["newsletter_sent"]) + int(row["other_sent"])
                rem = max(0, min(daily_cap - total, newsletter_cap - int(row["newsletter_sent"])))
                return rem, total, daily_cap

    return newsletter_cap, 0, daily_cap


def reserve_daily_newsletter_slot_db() -> tuple[bool, int]:
    """Atomically reserve 1 daily Brevo newsletter slot while protecting `BREVO_AUTH_RESERVE`."""
    daily_cap, auth_reserve = get_brevo_cap_config()
    newsletter_cap = max(0, daily_cap - auth_reserve)
    today = _utc_today_iso()

    if not has_postgres():
        return True, newsletter_cap

    with _connect() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO email_daily_usage (usage_date, auth_sent, newsletter_sent, other_sent)
                VALUES (%s, 0, 0, 0)
                ON CONFLICT (usage_date) DO NOTHING
                """,
                (today,),
            )
            cur.execute(
                """
                UPDATE email_daily_usage
                SET newsletter_sent = newsletter_sent + 1, updated_at = NOW()
                WHERE usage_date = %s
                  AND (auth_sent + newsletter_sent + other_sent) < %s
                  AND (newsletter_sent + other_sent) < %s
                RETURNING auth_sent, newsletter_sent, other_sent
                """,
                (today, daily_cap, newsletter_cap),
            )
            row = cur.fetchone()
        conn.commit()
        if not row:
            return False, 0
        total = int(row["auth_sent"]) + int(row["newsletter_sent"]) + int(row["other_sent"])
        rem = max(0, min(daily_cap - total, newsletter_cap - int(row["newsletter_sent"])))
        return True, rem


def release_daily_newsletter_slot_db() -> None:
    if not has_postgres():
        return
    today = _utc_today_iso()
    with _connect() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE email_daily_usage
                SET newsletter_sent = GREATEST(0, newsletter_sent - 1), updated_at = NOW()
                WHERE usage_date = %s
                """,
                (today,),
            )
        conn.commit()


def is_newsletter_already_sent_db(subscriber_id: str, edition_date: str) -> bool:
    if not has_postgres() or not subscriber_id:
        return False
    idem_key = f"newsletter:{subscriber_id}:{edition_date}"
    with _connect() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT status FROM email_send_log WHERE idempotency_key = %s",
                (idem_key,),
            )
            row = cur.fetchone()
            return bool(row and row.get("status") == "sent")


def claim_send_log_db(
    *,
    subscriber_id: str | None,
    email: str,
    edition_date: str,
    idempotency_key: str,
    email_type: str = "newsletter",
) -> tuple[bool, str | None, str | None]:
    """Returns (already_sent, log_id, existing_provider_message_id)."""
    if not has_postgres():
        return False, None, None
    clean = email.strip().lower()
    with _connect() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, status, provider_message_id FROM email_send_log WHERE idempotency_key = %s",
                (idempotency_key,),
            )
            existing = cur.fetchone()
            if existing:
                if existing["status"] == "sent":
                    return True, str(existing["id"]), existing.get("provider_message_id")
                cur.execute(
                    """
                    UPDATE email_send_log
                    SET status = 'sending', attempts = attempts + 1, updated_at = NOW()
                    WHERE id = %s
                    """,
                    (existing["id"],),
                )
                conn.commit()
                return False, str(existing["id"]), None

            cur.execute(
                """
                INSERT INTO email_send_log (
                    subscriber_id, user_email, email_type, edition_date,
                    idempotency_key, status, provider, attempts
                )
                VALUES (%s, %s, %s, %s, %s, 'sending', 'brevo', 1)
                RETURNING id
                """,
                (subscriber_id, clean, email_type, edition_date, idempotency_key),
            )
            row = cur.fetchone()
        conn.commit()
        return False, str(row["id"]) if row else None, None


def finalize_send_log_db(
    *,
    log_id: str | None,
    status: str,
    provider_message_id: str | None = None,
    error: str | None = None,
) -> None:
    if not has_postgres() or not log_id:
        return
    with _connect() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE email_send_log
                SET status = %s,
                    provider_message_id = COALESCE(%s, provider_message_id),
                    last_error = %s,
                    updated_at = NOW()
                WHERE id = %s
                """,
                (
                    status,
                    provider_message_id,
                    error[:1000] if error else None,
                    log_id,
                ),
            )
        conn.commit()


# ---------------------------------------------------------------------------
# Cost Control: Digest Cache by Preference Combo + Stored-HTML Retry
# ---------------------------------------------------------------------------

def get_cached_digest_db(
    edition_date: str,
    preference_hash: str,
    market_slot: str = "default",
) -> dict[str, Any] | None:
    if not has_postgres() or not preference_hash:
        return None
    with _connect() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT digest_json, market_data_json, fact_check_json, word_count, model_used
                FROM digest_cache
                WHERE edition_date = %s AND preference_hash = %s AND market_slot = %s
                """,
                (edition_date, preference_hash, market_slot),
            )
            row = cur.fetchone()
            return dict(row) if row else None


def save_cached_digest_db(
    *,
    edition_date: str,
    preference_hash: str,
    market_slot: str,
    digest_obj: dict[str, Any],
    market_data: list[dict[str, Any]],
    fact_check: dict[str, Any],
    word_count: int,
    model_used: str,
) -> None:
    if not has_postgres() or not preference_hash:
        return
    with _connect() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO digest_cache (
                    edition_date, preference_hash, market_slot,
                    digest_json, market_data_json, fact_check_json,
                    word_count, model_used
                )
                VALUES (%s, %s, %s, %s::jsonb, %s::jsonb, %s::jsonb, %s, %s)
                ON CONFLICT (edition_date, preference_hash, market_slot) DO UPDATE
                SET digest_json = EXCLUDED.digest_json,
                    market_data_json = EXCLUDED.market_data_json,
                    fact_check_json = EXCLUDED.fact_check_json,
                    word_count = EXCLUDED.word_count,
                    model_used = EXCLUDED.model_used
                """,
                (
                    edition_date,
                    preference_hash,
                    market_slot,
                    json.dumps(digest_obj),
                    json.dumps(market_data),
                    json.dumps(fact_check),
                    int(word_count),
                    model_used,
                ),
            )
        conn.commit()


def get_stored_retry_digest_db(subscriber_id: str, edition_date: str) -> dict[str, Any] | None:
    """Fetch previously generated & fact-checked HTML so failed/deferred sends retry with 0 LLM calls."""
    if not has_postgres() or not subscriber_id:
        return None
    with _connect() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, subject, html_content, word_count, preference_hash, status
                FROM digest_runs
                WHERE subscriber_id = %s
                  AND edition_date = %s
                  AND html_content IS NOT NULL
                  AND fact_check_passed = TRUE
                  AND status IN ('generated', 'failed', 'deferred_cap')
                LIMIT 1
                """,
                (subscriber_id, edition_date),
            )
            row = cur.fetchone()
            return dict(row) if row else None


# ---------------------------------------------------------------------------
# Sent History & Digest Runs Persistence
# ---------------------------------------------------------------------------

def load_sent_history_db(email: str, days: int = 10) -> list[dict[str, Any]]:
    if not has_postgres():
        return []
    key = email.strip().lower()
    cutoff = (datetime.now(NY_TZ).date() - timedelta(days=days)).isoformat()
    with _connect() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT title, link, sent_date
                FROM sent_history
                WHERE subscriber_email = %s AND sent_date >= %s
                ORDER BY sent_date DESC
                """,
                (key, cutoff),
            )
            return [
                {"title": r["title"], "link": r["link"], "date": str(r["sent_date"])}
                for r in cur.fetchall()
            ]


def record_sent_history_db(email: str, entries: list[dict[str, Any]]) -> int:
    if not has_postgres() or not entries:
        return 0
    key = email.strip().lower()
    today = datetime.now(NY_TZ).date().isoformat()
    inserted = 0
    with _connect() as conn:
        with conn.cursor() as cur:
            for e in entries:
                title = (e.get("title") or "").strip()
                link = (e.get("link") or "").strip()
                if not title:
                    continue
                art_key = (link.split("?")[0].rstrip("/").lower() or title.lower())[:250]
                cur.execute(
                    """
                    INSERT INTO sent_history (subscriber_email, article_key, title, link, sent_date)
                    VALUES (%s, %s, %s, %s, %s)
                    ON CONFLICT (subscriber_email, article_key) DO UPDATE
                    SET sent_date = EXCLUDED.sent_date
                    """,
                    (key, art_key, title[:500], link[:1000], today),
                )
                inserted += 1
        conn.commit()
    return inserted


def record_digest_run_db(
    *,
    subscriber_id: str | None,
    status: str,
    subject: str,
    html_content: str | None,
    word_count: int = 0,
    fact_check_passed: bool = False,
    provider_message_id: str | None = None,
    resend_email_id: str | None = None,
    error_message: str | None = None,
    edition_date: str | None = None,
    preference_hash: str | None = None,
) -> None:
    """Upsert digest run per (subscriber_id, edition_date) — called BEFORE send and updated AFTER send."""
    if not subscriber_id:
        return
    ed_date = edition_date or datetime.now(NY_TZ).date().isoformat()
    msg_id = provider_message_id or resend_email_id

    if has_postgres():
        with _connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO digest_runs (
                        subscriber_id, edition_date, preference_hash, status, subject,
                        html_content, word_count, fact_check_passed,
                        provider_message_id, resend_email_id, error_message, updated_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NOW())
                    ON CONFLICT (subscriber_id, edition_date) DO UPDATE
                    SET status = EXCLUDED.status,
                        subject = EXCLUDED.subject,
                        html_content = COALESCE(EXCLUDED.html_content, digest_runs.html_content),
                        word_count = GREATEST(EXCLUDED.word_count, digest_runs.word_count),
                        fact_check_passed = EXCLUDED.fact_check_passed OR digest_runs.fact_check_passed,
                        provider_message_id = COALESCE(EXCLUDED.provider_message_id, digest_runs.provider_message_id),
                        resend_email_id = COALESCE(EXCLUDED.resend_email_id, digest_runs.resend_email_id),
                        error_message = EXCLUDED.error_message,
                        updated_at = NOW()
                    """,
                    (
                        subscriber_id,
                        ed_date,
                        preference_hash,
                        status,
                        subject[:300],
                        html_content,
                        int(word_count),
                        bool(fact_check_passed),
                        msg_id,
                        msg_id,
                        error_message[:1000] if error_message else None,
                    ),
                )
            conn.commit()
        return

    if LOCAL_DB_PATH.is_file():
        data = json.loads(LOCAL_DB_PATH.read_text(encoding="utf-8"))
        runs = data.setdefault("digest_runs", [])
        runs.insert(
            0,
            {
                "id": f"run_{int(datetime.now(NY_TZ).timestamp())}",
                "subscriber_id": subscriber_id,
                "edition_date": ed_date,
                "preference_hash": preference_hash,
                "status": status,
                "subject": subject,
                "html_content": html_content,
                "word_count": word_count,
                "fact_check_passed": fact_check_passed,
                "provider_message_id": msg_id,
                "resend_email_id": msg_id,
                "error_message": error_message,
                "created_at": datetime.now(NY_TZ).isoformat(),
            },
        )
        data["digest_runs"] = runs[:50]
        LOCAL_DB_PATH.write_text(json.dumps(data, indent=2), encoding="utf-8")


_CHART_UPLOAD_CACHE: dict[str, str] = {}
_STORY_CARD_MEM_CACHE: dict[str, dict[tuple[str, str], dict[str, Any]]] = {}


def load_story_cards_db(edition_date: str) -> dict[tuple[str, str], dict[str, Any]]:
    """Load all fact-checked reusable daily story/section cards for `edition_date` in one query.

    Shared across all subscribers & timezone runs on the same calendar day so identical stories,
    economic events, commodity notes, stock movers, sports recaps, and scored articles are
    synthesized ONCE instead of once per subscriber.
    """
    if edition_date in _STORY_CARD_MEM_CACHE:
        return _STORY_CARD_MEM_CACHE[edition_date]

    cards: dict[tuple[str, str], dict[str, Any]] = {}
    if has_postgres():
        try:
            with _connect() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT card_type, card_key, card_json
                        FROM daily_story_cards
                        WHERE edition_date = %s AND fact_check_passed = TRUE
                        """,
                        (edition_date,),
                    )
                    for row in cur.fetchall():
                        ctype = str(row["card_type"])
                        ckey = str(row["card_key"])
                        cjson = row["card_json"]
                        if isinstance(cjson, str):
                            cjson = json.loads(cjson)
                        if isinstance(cjson, dict):
                            cards[(ctype, ckey)] = cjson
        except Exception as exc:
            print(f"[CARD CACHE READ WARNING] {exc}")

    _STORY_CARD_MEM_CACHE[edition_date] = cards
    return cards


def save_story_cards_db(
    edition_date: str,
    cards: list[tuple[str, str, dict[str, Any]]],
    *,
    model_used: str = "",
) -> int:
    """Upsert reusable fact-checked story/section cards into `daily_story_cards` and RAM cache."""
    if not cards:
        return 0
    mem = _STORY_CARD_MEM_CACHE.setdefault(edition_date, {})
    for ctype, ckey, cjson in cards:
        mem[(ctype, ckey)] = cjson

    if not has_postgres():
        return len(cards)

    saved = 0
    try:
        with _connect() as conn:
            with conn.cursor() as cur:
                for ctype, ckey, cjson in cards:
                    cur.execute(
                        """
                        INSERT INTO daily_story_cards (
                            edition_date, card_type, card_key, card_json, fact_check_passed, model_used
                        )
                        VALUES (%s, %s, %s, %s::jsonb, TRUE, %s)
                        ON CONFLICT (edition_date, card_type, card_key) DO UPDATE
                        SET card_json = EXCLUDED.card_json,
                            fact_check_passed = TRUE,
                            model_used = EXCLUDED.model_used
                        """,
                        (
                            edition_date,
                            ctype[:64],
                            ckey[:240],
                            json.dumps(cjson, ensure_ascii=False, separators=(",", ":")),
                            (model_used or "")[:120],
                        ),
                    )
                    saved += 1
            conn.commit()
    except Exception as exc:
        print(f"[CARD CACHE WRITE WARNING] {exc}")
    return saved


def save_chart_png_db(raw_bytes: bytes) -> str | None:
    """Persist a chart PNG in Neon Postgres (`digest_charts`) and return its content-hash ID."""
    if not raw_bytes or not has_postgres():
        return None
    chart_id = hashlib.sha256(raw_bytes).hexdigest()[:24]
    if chart_id in _CHART_UPLOAD_CACHE:
        return _CHART_UPLOAD_CACHE[chart_id]
    try:
        with _connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    CREATE TABLE IF NOT EXISTS digest_charts (
                      id TEXT PRIMARY KEY,
                      mime_type TEXT NOT NULL DEFAULT 'image/png',
                      data BYTEA NOT NULL,
                      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    )
                    """
                )
                cur.execute(
                    """
                    INSERT INTO digest_charts (id, mime_type, data, created_at)
                    VALUES (%s, 'image/png', %s, NOW())
                    ON CONFLICT (id) DO NOTHING
                    """,
                    (chart_id, raw_bytes),
                )
            conn.commit()
        _CHART_UPLOAD_CACHE[chart_id] = chart_id
        return chart_id
    except Exception as exc:
        print(f"[CHART UPLOAD WARNING] {exc}")
        return None


def prune_old_records_db() -> None:
    """Keep Neon Postgres well within the 1 GB free tier permanently."""
    if not has_postgres():
        return
    try:
        with _connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE digest_runs SET html_content = NULL WHERE created_at < NOW() - INTERVAL '14 days' AND html_content IS NOT NULL"
                )
                cur.execute(
                    "DELETE FROM sent_history WHERE sent_date < CURRENT_DATE - 30"
                )
                cur.execute(
                    "DELETE FROM digest_cache WHERE edition_date < CURRENT_DATE - 7"
                )
                cur.execute(
                    "DELETE FROM daily_story_cards WHERE edition_date < CURRENT_DATE - 7"
                )
                cur.execute(
                    "DELETE FROM digest_charts WHERE created_at < NOW() - INTERVAL '30 days'"
                )
            conn.commit()
    except Exception as exc:
        print(f"[DB PRUNE WARNING] {exc}")
