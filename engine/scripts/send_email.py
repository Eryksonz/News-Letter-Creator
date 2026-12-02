"""Stage 6 – Send rendered daily briefing via Resend with inline CID chart attachments."""

from __future__ import annotations

import argparse
import base64
import json
import os
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

import pytz
import requests
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = PROJECT_ROOT.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
load_dotenv(REPO_ROOT / ".env", override=False)
load_dotenv(PROJECT_ROOT / ".env", override=False)

from render_email import (
    SPARK_DIR,
    render_digest_html,
    sparkline_cid,
    sparkline_filename,
    stock_chart_cid,
    stock_chart_filename,
)

NY_TZ = pytz.timezone("America/New_York")
RESEND_API_URL = "https://api.resend.com/emails"
DEFAULT_FROM = "Daily Briefing <onboarding@resend.dev>"
DEFAULT_DIGEST_PATH = PROJECT_ROOT / "data" / "digest.json"
OUTPUT_DIR = PROJECT_ROOT / "output"


def build_inline_attachments(digest: dict[str, Any], market_data: list[dict[str, Any]]) -> list[dict[str, str]]:
    attachments: list[dict[str, str]] = []
    seen_cids: set[str] = set()

    mkt_by_name = {m["name"]: m for m in market_data}
    for cnote in digest.get("commodity_notes", []):
        m = mkt_by_name.get(cnote.get("name", ""), {})
        ticker = m.get("ticker") or cnote.get("ticker") or ""
        if not ticker:
            continue
        fname = sparkline_filename(ticker)
        cid = sparkline_cid(ticker)
        fpath = SPARK_DIR / fname
        if fpath.is_file() and cid not in seen_cids:
            attachments.append({
                "content": base64.b64encode(fpath.read_bytes()).decode("ascii"),
                "filename": fname,
                "content_id": cid,
            })
            seen_cids.add(cid)

    sotd = digest.get("stock_of_the_day")
    if isinstance(sotd, dict):
        raw_ticker = (sotd.get("ticker") or "").strip().upper()
        fname = sotd.get("chart_file") or (stock_chart_filename(raw_ticker) if raw_ticker else "")
        if fname:
            cid = stock_chart_cid(raw_ticker) if raw_ticker else Path(fname).stem
            fpath = SPARK_DIR / fname
            if fpath.is_file() and cid not in seen_cids:
                attachments.append({
                    "content": base64.b64encode(fpath.read_bytes()).decode("ascii"),
                    "filename": fname,
                    "content_id": cid,
                })
                seen_cids.add(cid)

    return attachments


def send_digest_email(
    payload: dict[str, Any],
    *,
    to_override: str | None = None,
    dry_run: bool = False,
    target_read_minutes: int = 5,
) -> dict[str, Any]:
    fc = payload.get("fact_check") or {}
    if not fc.get("passed", False):
        raise RuntimeError(
            f"Refusing to send email: fact_check.passed is {fc.get('passed')!r} (flagged={fc.get('flagged_count')})."
        )

    user = payload.get("user") or {}
    recipient = (to_override or user.get("email") or "").strip().lower()
    if not recipient:
        raise ValueError("Recipient email is missing from digest payload.")

    newsletter_title = user.get("newsletter_title") or "Daily Briefing"
    enabled_sections = user.get("enabled_sections")
    manage_token = user.get("manage_token")
    app_url = (os.getenv("NEXT_PUBLIC_APP_URL") or "").strip().rstrip("/")
    manage_url = f"{app_url}/manage/{manage_token}" if (app_url and manage_token) else None

    sender = (os.getenv("RESEND_FROM") or DEFAULT_FROM).strip()
    now_ny = datetime.now(NY_TZ)
    date_label = now_ny.strftime("%A, %B %d, %Y")
    subject = f"{newsletter_title} — {now_ny.strftime('%b %d, %Y')}"

    digest = payload["digest"]
    market_data = payload.get("market_data", [])
    attachments = build_inline_attachments(digest, market_data)

    html_preview = render_digest_html(
        digest=digest,
        market_data=market_data,
        date_label=date_label,
        user_name=user.get("name", "Reader"),
        newsletter_title=newsletter_title,
        target_read_minutes=target_read_minutes,
        enabled_sections=enabled_sections,
        manage_url=manage_url,
        embed_mode="data_uri",
    )

    if dry_run:
        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        safe_id = "".join(c if c.isalnum() else "_" for c in str(user.get("id") or "preview"))[:24]
        out_html = OUTPUT_DIR / f"digest_{safe_id}_{now_ny.strftime('%Y-%m-%d')}.html"
        out_html.write_text(html_preview, encoding="utf-8")
        return {
            "status": "dry_run",
            "from": sender,
            "to": recipient,
            "subject": subject,
            "inline_attachments": [a["content_id"] for a in attachments],
            "preview_html": str(out_html),
            "html_content": html_preview,
        }

    api_key = (os.getenv("RESEND_API_KEY") or "").strip()
    if not api_key:
        raise RuntimeError("RESEND_API_KEY is not set in environment or .env; cannot send via Resend.")

    html_cid = render_digest_html(
        digest=digest,
        market_data=market_data,
        date_label=date_label,
        user_name=user.get("name", "Reader"),
        newsletter_title=newsletter_title,
        target_read_minutes=target_read_minutes,
        enabled_sections=enabled_sections,
        manage_url=manage_url,
        embed_mode="cid",
    )

    body: dict[str, Any] = {
        "from": sender,
        "to": [recipient],
        "subject": subject,
        "html": html_cid,
    }
    if attachments:
        body["attachments"] = attachments

    resp = requests.post(
        RESEND_API_URL,
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        json=body,
        timeout=30,
    )
    if resp.status_code >= 400:
        raise RuntimeError(f"Resend API error HTTP {resp.status_code}: {resp.text[:400]}")

    data = resp.json()
    return {
        "status": "sent",
        "id": data.get("id"),
        "from": sender,
        "to": recipient,
        "subject": subject,
        "inline_attachments": [a["content_id"] for a in attachments],
        "html_content": html_preview,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Stage 6 – Send daily digest email via Resend")
    parser.add_argument("--digest", type=str, default=str(DEFAULT_DIGEST_PATH))
    parser.add_argument("--to", type=str, default=None)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    digest_path = Path(args.digest)
    if not digest_path.is_file():
        print(f"Digest JSON not found: {digest_path}", file=sys.stderr)
        sys.exit(1)

    payload = json.loads(digest_path.read_text(encoding="utf-8"))
    result = send_digest_email(payload, to_override=args.to, dry_run=args.dry_run)
    print(f"Delivery status: {result['status']} | To: {result['to']} | Subject: {result['subject']}")


if __name__ == "__main__":
    main()
