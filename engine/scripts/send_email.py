"""Stage 6 – Send rendered daily briefing via Brevo Transactional Email API.

Features:
  - Sends from newsletter subdomain (`BREVO_NEWS_FROM`, e.g., Daily Briefing <briefing@news.mydomain.com>)
  - Signs tamper-proof HMAC-SHA256 one-click unsubscribe URLs matching `src/lib/unsubscribe.ts`
  - Attaches RFC 8058 `List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers
  - Checks `email_suppressions` before sending
  - Enforces idempotency per `(subscriber_id, edition_date)` via `email_send_log`
  - Enforces atomic daily Brevo cap via `email_daily_usage` (preserving `BREVO_AUTH_RESERVE` for logins)
  - Exponential backoff retries (3 attempts) on transient 429 / 5xx / network failures
  - Supports zero-LLM retry of previously stored rendered HTML (`send_prebuilt_html_email`)
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import json
import os
import random
import re
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import quote

import pytz
import requests
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = PROJECT_ROOT.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
load_dotenv(REPO_ROOT / ".env", override=False)
load_dotenv(PROJECT_ROOT / ".env", override=False)

from db_store import (
    claim_send_log_db,
    finalize_send_log_db,
    is_email_suppressed_db,
    release_daily_newsletter_slot_db,
    reserve_daily_newsletter_slot_db,
)
from render_email import (
    SPARK_DIR,
    render_digest_html,
    sparkline_filename,
    stock_chart_filename,
)

NY_TZ = pytz.timezone("America/New_York")
BREVO_API_URL = "https://api.brevo.com/v3/smtp/email"
DEFAULT_NEWS_FROM = "Daily Briefing <briefing@news.example.com>"
DEFAULT_DIGEST_PATH = PROJECT_ROOT / "data" / "digest.json"
OUTPUT_DIR = PROJECT_ROOT / "output"


def _parse_sender(raw: str) -> dict[str, str]:
    clean = (raw or DEFAULT_NEWS_FROM).strip()
    m = re.match(r'^(.+?)\s*<([^<>]+)>$', clean)
    if m:
        name = m.group(1).strip().strip('"').strip("'") or "Daily Briefing"
        email = m.group(2).strip()
        return {"name": name, "email": email}
    if "@" in clean:
        return {"name": "Daily Briefing", "email": clean}
    return {"name": "Daily Briefing", "email": "briefing@news.example.com"}


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def build_unsubscribe_url(app_url: str, subscriber_id: str, email: str) -> str | None:
    """Sign HMAC-SHA256 one-click unsubscribe URL identical to `src/lib/unsubscribe.ts`."""
    base = (app_url or "").strip().rstrip("/")
    if not base or not email:
        return None
    secret = (
        (os.getenv("UNSUBSCRIBE_SECRET") or "").strip()
        or (os.getenv("BETTER_AUTH_SECRET") or "").strip()
        or (os.getenv("SESSION_SECRET") or "").strip()
        or "dev-insecure-unsubscribe-secret-change-in-prod"
    )
    payload_bytes = json.dumps(
        {"subId": str(subscriber_id or ""), "email": email.strip().lower()},
        separators=(",", ":"),
    ).encode("utf-8")
    body = _b64url(payload_bytes)
    sig = _b64url(hmac.new(secret.encode("utf-8"), body.encode("utf-8"), hashlib.sha256).digest())
    token = f"{body}.{sig}"
    return f"{base}/api/unsubscribe?token={quote(token, safe='')}"


def build_brevo_attachments(digest: dict[str, Any], market_data: list[dict[str, Any]]) -> list[dict[str, str]]:
    """Build base64 attachments for Brevo transactional API (matches inline `cid:` filenames if used)."""
    attachments: list[dict[str, str]] = []
    seen_names: set[str] = set()

    mkt_by_name = {m["name"]: m for m in market_data}
    for cnote in digest.get("commodity_notes", []):
        m = mkt_by_name.get(cnote.get("name", ""), {})
        ticker = m.get("ticker") or cnote.get("ticker") or ""
        if not ticker:
            continue
        fname = sparkline_filename(ticker)
        fpath = SPARK_DIR / fname
        if fpath.is_file() and fname not in seen_names:
            attachments.append({
                "name": fname,
                "content": base64.b64encode(fpath.read_bytes()).decode("ascii"),
            })
            seen_names.add(fname)

    sotd = digest.get("stock_of_the_day")
    if isinstance(sotd, dict):
        raw_ticker = (sotd.get("ticker") or "").strip().upper()
        fname = sotd.get("chart_file") or (stock_chart_filename(raw_ticker) if raw_ticker else "")
        if fname and fname not in seen_names:
            fpath = SPARK_DIR / fname
            if fpath.is_file():
                attachments.append({
                    "name": fname,
                    "content": base64.b64encode(fpath.read_bytes()).decode("ascii"),
                })
                seen_names.add(fname)

    return attachments


def _send_via_brevo_with_retry(
    *,
    recipient: str,
    recipient_name: str,
    subject: str,
    html_content: str,
    idempotency_key: str,
    unsubscribe_url: str | None,
    attachments: list[dict[str, str]] | None = None,
    max_attempts: int = 3,
) -> tuple[bool, str | None, str | None, bool]:
    """Send via Brevo `/v3/smtp/email` with exponential backoff.

    Returns `(ok, provider_message_id, error_message, should_release_slot)`.
    """
    api_key = (os.getenv("BREVO_API_KEY") or "").strip()
    if not api_key:
        return False, None, "BREVO_API_KEY is not set in environment", True

    sender = _parse_sender(os.getenv("BREVO_NEWS_FROM") or DEFAULT_NEWS_FROM)
    reply_raw = (os.getenv("BREVO_NEWS_REPLY_TO") or "").strip()

    headers_map: dict[str, str] = {"X-Idempotency-Key": idempotency_key}
    if unsubscribe_url:
        headers_map["List-Unsubscribe"] = f"<{unsubscribe_url}>"
        headers_map["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"

    body: dict[str, Any] = {
        "sender": sender,
        "to": [{"email": recipient, "name": recipient_name or "Reader"}],
        "subject": subject,
        "htmlContent": html_content,
        "headers": headers_map,
        "tags": ["newsletter", "daily-briefing"],
    }
    if reply_raw:
        body["replyTo"] = _parse_sender(reply_raw)
    if attachments:
        body["attachment"] = attachments

    last_err = "Unknown Brevo error"
    for attempt in range(1, max_attempts + 1):
        try:
            resp = requests.post(
                BREVO_API_URL,
                headers={
                    "api-key": api_key,
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                },
                json=body,
                timeout=25,
            )
            if 200 <= resp.status_code < 300:
                data = resp.json() if resp.content else {}
                return True, data.get("messageId"), None, False

            last_err = f"Brevo HTTP {resp.status_code}: {resp.text[:350]}"
            retryable = resp.status_code == 429 or resp.status_code >= 500
            if not retryable or attempt == max_attempts:
                release = (400 <= resp.status_code < 500 and resp.status_code != 429)
                return False, None, last_err, release

            retry_after = resp.headers.get("Retry-After")
            if retry_after and retry_after.isdigit() and int(retry_after) <= 15:
                delay = float(retry_after)
            else:
                delay = min(10.0, 1.0 * (2.2 ** (attempt - 1))) + random.uniform(0.2, 0.7)
            print(f"  [BREVO RETRY] attempt {attempt}/{max_attempts} failed ({resp.status_code}); sleeping {delay:.1f}s...")
            time.sleep(delay)
        except Exception as exc:
            last_err = f"Brevo network error: {exc}"
            if attempt == max_attempts:
                return False, None, last_err, True
            delay = 1.0 * (2.2 ** (attempt - 1)) + random.uniform(0.2, 0.7)
            print(f"  [BREVO RETRY] attempt {attempt}/{max_attempts} network error; sleeping {delay:.1f}s...")
            time.sleep(delay)

    return False, None, last_err, True


def render_personalized_digest(
    payload: dict[str, Any],
    *,
    target_read_minutes: int = 5,
    edition_date: str | None = None,
    scheduled_time_local: str | None = None,
) -> dict[str, Any]:
    """Render HTML + subject + unsubscribe URL BEFORE sending so content can be stored for zero-LLM retries."""
    user = payload.get("user") or {}
    recipient = (user.get("email") or "").strip().lower()
    newsletter_title = user.get("newsletter_title") or "Daily Briefing"
    enabled_sections = user.get("enabled_sections")
    sub_id = str(user.get("id") or "")

    app_url = (
        os.getenv("NEXT_APP_URL")
        or os.getenv("NEXT_PUBLIC_APP_URL")
        or os.getenv("BETTER_AUTH_URL")
        or ""
    ).strip().rstrip("/")
    if app_url.startswith("https://www."):
        app_url = "https://" + app_url[len("https://www."):]
    manage_url = f"{app_url}/dashboard" if app_url else None
    unsubscribe_url = build_unsubscribe_url(app_url, sub_id, recipient)

    tz_name = user.get("timezone") or "America/New_York"
    try:
        user_tz = pytz.timezone(tz_name)
    except Exception:
        user_tz = NY_TZ
    now_local = datetime.now(user_tz)
    ed_date = edition_date or now_local.date().isoformat()
    date_label = now_local.strftime("%A, %B %d, %Y")
    subject = f"{newsletter_title} — {now_local.strftime('%b %d, %Y')}"

    # Show a friendly beta apology note if delivering > 15 minutes after scheduled local time
    late_notice: str | None = None
    sched_raw = (scheduled_time_local or user.get("delivery_time_local") or "").strip()
    if sched_raw and ":" in sched_raw:
        try:
            sh, sm = [int(p) for p in sched_raw.split(":", 1)]
            delay_min = (now_local.hour * 60 + now_local.minute) - (sh * 60 + sm)
            if delay_min > 15:
                late_notice = (
                    "Sorry for the late arrival today — Briefing Studio is still in beta, "
                    "so some things are not working perfectly yet. Thanks for bearing with us."
                )
        except Exception:
            pass

    digest = payload["digest"]
    market_data = payload.get("market_data", [])

    # Host chart PNGs over HTTPS (`/api/charts/<hash>.png`) so Gmail, Outlook, Yahoo,
    # Apple Mail, and ProtonMail all render graphics reliably (Gmail strips data: URIs).
    embed_mode = "hosted_url" if (app_url and os.getenv("DATABASE_URL")) else "data_uri"
    html_content = render_digest_html(
        digest=digest,
        market_data=market_data,
        date_label=date_label,
        user_name=user.get("name", "Reader"),
        newsletter_title=newsletter_title,
        target_read_minutes=target_read_minutes,
        enabled_sections=enabled_sections,
        manage_url=manage_url,
        unsubscribe_url=unsubscribe_url,
        embed_mode=embed_mode,
        late_notice=late_notice,
        app_url=app_url or None,
    )

    return {
        "edition_date": ed_date,
        "date_label": date_label,
        "subject": subject,
        "html_content": html_content,
        "manage_url": manage_url,
        "unsubscribe_url": unsubscribe_url,
    }


def send_prebuilt_html_email(
    *,
    subscriber_id: str | None,
    recipient: str,
    recipient_name: str,
    subject: str,
    html_content: str,
    edition_date: str,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Send pre-rendered HTML via Brevo with suppression, idempotency, cap enforcement, and retries."""
    clean_email = recipient.strip().lower()
    if not clean_email:
        raise ValueError("Recipient email is missing.")

    app_url = (
        os.getenv("NEXT_APP_URL")
        or os.getenv("NEXT_PUBLIC_APP_URL")
        or os.getenv("BETTER_AUTH_URL")
        or ""
    ).strip().rstrip("/")
    unsubscribe_url = build_unsubscribe_url(app_url, str(subscriber_id or ""), clean_email)
    idem_key = f"newsletter:{subscriber_id or clean_email}:{edition_date}"

    if dry_run:
        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        safe_id = "".join(c if c.isalnum() else "_" for c in str(subscriber_id or "preview"))[:24]
        out_html = OUTPUT_DIR / f"digest_{safe_id}_{edition_date}.html"
        out_html.write_text(html_content, encoding="utf-8")
        return {
            "status": "dry_run",
            "to": clean_email,
            "subject": subject,
            "preview_html": str(out_html),
            "html_content": html_content,
            "id": None,
        }

    # 1. Suppression check
    if is_email_suppressed_db(clean_email):
        _, log_id, _ = claim_send_log_db(
            subscriber_id=subscriber_id,
            email=clean_email,
            edition_date=edition_date,
            idempotency_key=idem_key,
        )
        finalize_send_log_db(log_id=log_id, status="suppressed", error="Address is suppressed")
        return {
            "status": "suppressed",
            "to": clean_email,
            "subject": subject,
            "html_content": html_content,
            "id": None,
        }

    # 2. Idempotency check (guarantee zero duplicate sends for the same local day)
    already_sent, log_id, existing_msg_id = claim_send_log_db(
        subscriber_id=subscriber_id,
        email=clean_email,
        edition_date=edition_date,
        idempotency_key=idem_key,
    )
    if already_sent:
        return {
            "status": "already_sent",
            "to": clean_email,
            "subject": subject,
            "html_content": html_content,
            "id": existing_msg_id,
        }

    # 3. Atomic daily Brevo cap check (protects auth login OTP/magic-link reserve!)
    allowed, remaining = reserve_daily_newsletter_slot_db()
    if not allowed:
        err = "Brevo daily newsletter cap reached (preserving login email reserve); deferred for retry."
        finalize_send_log_db(log_id=log_id, status="deferred_cap", error=err)
        return {
            "status": "deferred_cap",
            "to": clean_email,
            "subject": subject,
            "html_content": html_content,
            "id": None,
            "error": err,
        }

    # 4. Send via Brevo with exponential backoff retries
    ok, msg_id, err, should_release = _send_via_brevo_with_retry(
        recipient=clean_email,
        recipient_name=recipient_name,
        subject=subject,
        html_content=html_content,
        idempotency_key=idem_key,
        unsubscribe_url=unsubscribe_url,
    )
    if not ok:
        if should_release:
            release_daily_newsletter_slot_db()
        finalize_send_log_db(log_id=log_id, status="failed", error=err)
        return {
            "status": "failed",
            "to": clean_email,
            "subject": subject,
            "html_content": html_content,
            "id": None,
            "error": err,
        }

    finalize_send_log_db(log_id=log_id, status="sent", provider_message_id=msg_id)
    return {
        "status": "sent",
        "id": msg_id,
        "to": clean_email,
        "subject": subject,
        "html_content": html_content,
        "remaining_newsletter_quota": remaining,
    }


def send_digest_email(
    payload: dict[str, Any],
    *,
    to_override: str | None = None,
    dry_run: bool = False,
    target_read_minutes: int = 5,
    edition_date: str | None = None,
) -> dict[str, Any]:
    fc = payload.get("fact_check") or {}
    if not fc.get("passed", False):
        raise RuntimeError(
            f"Refusing to send email: fact_check.passed is {fc.get('passed')!r} (flagged={fc.get('flagged_count')})."
        )

    user = payload.get("user") or {}
    recipient = (to_override or user.get("email") or "").strip().lower()
    rendered = render_personalized_digest(
        payload,
        target_read_minutes=target_read_minutes,
        edition_date=edition_date,
    )
    return send_prebuilt_html_email(
        subscriber_id=str(user.get("id") or "") or None,
        recipient=recipient,
        recipient_name=user.get("name") or "Reader",
        subject=rendered["subject"],
        html_content=rendered["html_content"],
        edition_date=rendered["edition_date"],
        dry_run=dry_run,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Stage 6 – Send daily digest email via Brevo")
    parser.add_argument("--digest", type=str, default=str(DEFAULT_DIGEST_PATH))
    parser.add_argument("--to", type=str, default=None)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    digest_path = Path(args.digest)
    if not digest_path.is_file():
        print(f"Digest file not found: {digest_path}", file=sys.stderr)
        sys.exit(1)

    payload = json.loads(digest_path.read_text(encoding="utf-8"))
    result = send_digest_email(payload, to_override=args.to, dry_run=args.dry_run)
    print(f"Delivery status: {result['status']} | To: {result['to']} | Subject: {result['subject']}")


if __name__ == "__main__":
    main()
