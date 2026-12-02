"""Postgres (Neon / Supabase) + local JSON fallback storage for the multi-user newsletter engine.

Reads DATABASE_URL from environment or root .env.
When DATABASE_URL is configured, loads active subscribers, reads/writes sent_history,
and records digest_runs (including rendered HTML) directly in Postgres.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import pytz
from dotenv import load_dotenv

ENGINE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ENGINE_ROOT.parent
# Load root .env first, then engine/.env as fallback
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


def load_subscribers_from_db(user_id: str | None = None) -> list[dict[str, Any]]:
    """Return active subscribers as a list of dicts with id, email, name, manage_token, profile_json."""
    if has_postgres():
        with _connect() as conn:
            with conn.cursor() as cur:
                if user_id:
                    cur.execute(
                        """
                        SELECT id, email, name, newsletter_title, profile_json, status, manage_token
                        FROM subscribers
                        WHERE id = %s AND status = 'active'
                        """,
                        (user_id,),
                    )
                else:
                    cur.execute(
                        """
                        SELECT id, email, name, newsletter_title, profile_json, status, manage_token
                        FROM subscribers
                        WHERE status = 'active'
                        ORDER BY created_at ASC
                        """
                    )
                rows = cur.fetchall()
                return [dict(r) for r in rows]

    # Local dev JSON fallback (mirrors src/lib/db.ts)
    if LOCAL_DB_PATH.is_file():
        data = json.loads(LOCAL_DB_PATH.read_text(encoding="utf-8"))
        subs = [s for s in data.get("subscribers", []) if s.get("status") == "active"]
        if user_id:
            subs = [s for s in subs if s.get("id") == user_id]
        return subs

    return []


def load_sent_history_db(email: str, days: int = 10) -> list[dict[str, Any]]:
    """Load recent sent-story history for `email` from Postgres (returns [] if DB unset)."""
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
            rows = cur.fetchall()
            return [
                {
                    "title": r["title"],
                    "link": r["link"],
                    "date": str(r["sent_date"]),
                }
                for r in rows
            ]


def record_sent_history_db(email: str, entries: list[dict[str, Any]]) -> int:
    """Insert sent items into Postgres sent_history table."""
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
    resend_email_id: str | None = None,
    error_message: str | None = None,
) -> None:
    """Persist digest run record in Postgres or local_db.json."""
    if not subscriber_id:
        return

    if has_postgres():
        with _connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO digest_runs (
                        subscriber_id, status, subject, html_content,
                        word_count, fact_check_passed, resend_email_id, error_message
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        subscriber_id,
                        status,
                        subject[:300],
                        html_content,
                        word_count,
                        fact_check_passed,
                        resend_email_id,
                        error_message[:1000] if error_message else None,
                    ),
                )
            conn.commit()
        return

    # Local dev JSON fallback
    if LOCAL_DB_PATH.is_file():
        data = json.loads(LOCAL_DB_PATH.read_text(encoding="utf-8"))
        runs = data.setdefault("digest_runs", [])
        runs.insert(
            0,
            {
                "id": f"run_{int(datetime.now(NY_TZ).timestamp())}",
                "subscriber_id": subscriber_id,
                "status": status,
                "subject": subject,
                "html_content": html_content,
                "word_count": word_count,
                "fact_check_passed": fact_check_passed,
                "resend_email_id": resend_email_id,
                "error_message": error_message,
                "created_at": datetime.now(NY_TZ).isoformat(),
            },
        )
        # Keep most recent 50 runs locally
        data["digest_runs"] = runs[:50]
        LOCAL_DB_PATH.write_text(json.dumps(data, indent=2), encoding="utf-8")
