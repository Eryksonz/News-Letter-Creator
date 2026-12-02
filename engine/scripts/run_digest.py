"""Stage 6 – Multi-user end-to-end daily newsletter runner.

Architecture:
  1. Loads active subscribers from Postgres/local_db (`--from-db`), a specific subscriber
     (`--user-id <id>`), a directory (`--profiles-dir`), or a single JSON (`--profile`).
  2. Builds a unified `engine/data/runtime_manifest.json` (union of all RSS feeds, market
     assets, and ESPN sports teams across eligible subscribers).
  3. Runs shared collection ONCE:
       - fetch_feeds.py
       - market_data.py
       - market_sparkline.py
       - article_window.py
       - sports_recap.py
  4. Runs per-user scoring, digest generation (with strict numeric fact-checking),
     Resend email delivery, sent_history tracking, and digest_runs persistence.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import traceback
from datetime import datetime, time, timedelta
from pathlib import Path

import pytz
from dateutil import parser as dateparser

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS_DIR))

from catalog_loader import RUNTIME_MANIFEST_PATH, build_runtime_manifest
from db_store import record_digest_run_db
from generate_digest import generate_for_user
from market_calendar import is_us_trading_day
from score_articles import score_for_user
from send_email import send_digest_email
from story_history import record_sent_digest
from user_profile import UserProfile, load_users

NY_TZ = pytz.timezone("America/New_York")
DELIVERY_WINDOW_MINUTES = 45


def _parse_now_et(now_str: str | None) -> datetime:
    if not now_str:
        return datetime.now(NY_TZ)
    dt = dateparser.parse(now_str)
    if dt.tzinfo is None:
        return NY_TZ.localize(dt)
    return dt.astimezone(NY_TZ)


def check_schedule_guard(user: UserProfile, now_ny: datetime, schedule_mode: str = "trading_day_only") -> tuple[bool, str]:
    d = now_ny.date()
    if user.weekdays_only and not is_us_trading_day(d):
        kind = "weekend" if d.weekday() >= 5 else "US market holiday"
        return False, f"Skipping: {d.isoformat()} is a {kind}."

    is_edt = bool(now_ny.dst())
    tz_abbr = now_ny.tzname() or ("EDT" if is_edt else "EST")

    if schedule_mode == "trading_day_only":
        return True, f"Guard passed ({d.isoformat()}, {now_ny.strftime('%H:%M')} {tz_abbr})."
    if schedule_mode == "edt_only":
        return (is_edt, f"ET is {tz_abbr} (expected EDT)")
    if schedule_mode == "est_only":
        return (not is_edt, f"ET is {tz_abbr} (expected EST)")

    hh, mm = (int(x) for x in user.delivery_time_et.split(":"))
    win_start = NY_TZ.localize(datetime.combine(d, time(hh, mm, 0)))
    win_end = win_start + timedelta(minutes=DELIVERY_WINDOW_MINUTES)
    if not (win_start <= now_ny <= win_end):
        return False, f"ET {now_ny.strftime('%H:%M')} outside {win_start.strftime('%H:%M')}-{win_end.strftime('%H:%M')}."
    return True, f"Guard passed ({now_ny.strftime('%H:%M')} ET)."


def _run_step(script_name: str, extra_args: list[str] | None = None) -> None:
    cmd = [sys.executable, "-u", str(SCRIPTS_DIR / script_name)] + (extra_args or [])
    print(f"\n>>> Running {script_name} {' '.join(extra_args or [])}".strip())
    res = subprocess.run(cmd, cwd=str(PROJECT_ROOT))
    if res.returncode != 0:
        raise RuntimeError(f"{script_name} failed with exit code {res.returncode}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Multi-user daily newsletter pipeline")
    parser.add_argument("--from-db", action="store_true", help="Load active subscribers from Postgres (DATABASE_URL) or local_db.json")
    parser.add_argument("--user-id", type=str, default=None, help="Run for a single subscriber ID from DB")
    parser.add_argument("--profile", type=str, default=None, help="Single user profile JSON")
    parser.add_argument("--profiles-dir", type=str, default=None, help="Directory of user profile JSONs")
    parser.add_argument("--dry-run", action="store_true", help="Generate preview HTML without sending via Resend")
    parser.add_argument("--force", action="store_true", help="Bypass schedule & holiday guards")
    parser.add_argument("--to", type=str, default=None, help="Optional recipient override for testing")
    parser.add_argument("--now", type=str, default=None, help="Override current ET time")
    parser.add_argument(
        "--schedule-mode",
        choices=["window", "edt_only", "est_only", "trading_day_only"],
        default="trading_day_only",
    )
    parser.add_argument("--batch-size", type=int, default=25)
    parser.add_argument("--allow-lite-fallback", action="store_true", default=True)
    parser.add_argument("--no-lite-fallback", dest="allow_lite_fallback", action="store_false")
    args = parser.parse_args()

    now_ny = _parse_now_et(args.now)
    users = load_users(
        profile_path=args.profile,
        profiles_dir=args.profiles_dir,
        from_db=args.from_db,
        user_id=args.user_id,
    )
    print(f"Current time (ET)  : {now_ny.strftime('%Y-%m-%d %H:%M:%S %Z')}")
    print(f"Loaded subscribers : {len(users)}")

    eligible_users: list[UserProfile] = []
    for u in users:
        if args.force:
            print(f"  [FORCE] {u.name} <{u.email}> ({u.newsletter_title})")
            eligible_users.append(u)
        else:
            ok, reason = check_schedule_guard(u, now_ny, schedule_mode=args.schedule_mode)
            print(f"  [GUARD] {u.name}: {reason}")
            if ok:
                eligible_users.append(u)

    if not eligible_users:
        print("No eligible subscribers to run at this time. Exiting cleanly (code 0).")
        return

    # Build unified collection manifest across all eligible subscribers
    manifest = build_runtime_manifest(eligible_users)
    RUNTIME_MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    RUNTIME_MANIFEST_PATH.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(
        f"\nUnified manifest   : {len(manifest['feeds'])} RSS feeds, "
        f"{len(manifest['market_assets'])} market assets, "
        f"{len(manifest['sports_recaps'])} ESPN recap teams"
    )

    # Step 1: Shared collection runs ONCE across all subscribers
    _run_step("fetch_feeds.py")
    _run_step("market_data.py")
    _run_step("market_sparkline.py")
    _run_step("article_window.py")
    _run_step("sports_recap.py")

    items = json.loads((PROJECT_ROOT / "data" / "fetched_items.json").read_text(encoding="utf-8"))
    items_by_id = {i["id"]: i for i in items}
    market_data = json.loads((PROJECT_ROOT / "data" / "market_data.json").read_text(encoding="utf-8"))
    article_matches = json.loads((PROJECT_ROOT / "data" / "article_matches.json").read_text(encoding="utf-8"))
    recaps_path = PROJECT_ROOT / "data" / "sports_recaps.json"
    all_sports_recaps = json.loads(recaps_path.read_text(encoding="utf-8")) if recaps_path.is_file() else {}

    # Step 2: Per-user scoring, generation, fact-checking, delivery & DB persistence
    failures = 0
    for u in eligible_users:
        print(f"\n================ SUBSCRIBER: {u.name} <{u.email}> ================")
        try:
            scored = score_for_user(
                u,
                items,
                batch_size=args.batch_size,
                allow_lite_fallback=args.allow_lite_fallback,
            )
            payload, fact_report, model_used = generate_for_user(
                u,
                market_data,
                items_by_id,
                article_matches,
                scored["selection"],
                all_sports_recaps=all_sports_recaps,
                allow_lite_fallback=args.allow_lite_fallback,
            )
            result = send_digest_email(
                payload,
                to_override=args.to or u.email,
                dry_run=args.dry_run,
                target_read_minutes=u.target_read_minutes,
            )
            print(
                f"[DELIVERY] {u.name}: status={result['status']}, to={result['to']}, "
                f"model={model_used}, words={payload['word_count']}, id={result.get('id')}"
            )
            if result.get("status") == "sent":
                n_rec = record_sent_digest(u.email, payload, fetched_items_by_id=items_by_id)
                print(f"[HISTORY] Recorded {n_rec} sent items for {u.email}")

            record_digest_run_db(
                subscriber_id=u.user_id if (args.from_db or args.user_id) else None,
                status=result["status"],
                subject=result["subject"],
                html_content=result.get("html_content"),
                word_count=int(payload.get("word_count", 0)),
                fact_check_passed=bool(fact_report.get("passed", False)),
                resend_email_id=result.get("id"),
            )
        except Exception as exc:
            failures += 1
            print(f"[ERROR] Failed for {u.name} <{u.email}>: {exc}", file=sys.stderr)
            traceback.print_exc()
            record_digest_run_db(
                subscriber_id=u.user_id if (args.from_db or args.user_id) else None,
                status="failed",
                subject=f"{u.newsletter_title} — Failed",
                html_content=None,
                fact_check_passed=False,
                error_message=str(exc),
            )

    if failures and failures == len(eligible_users):
        sys.exit(1)


if __name__ == "__main__":
    main()
