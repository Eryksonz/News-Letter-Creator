"""Stage 6 – Cost-controlled, timezone-aware multi-user daily newsletter runner.

Architecture:
  0. Filters active, double-opt-in-confirmed, non-suppressed subscribers whose
     `delivery_time_local` has arrived in THEIR OWN IANA timezone (with `--due-only`)
     and who have NOT already been sent today's local edition (idempotency check).
  1. Zero-LLM Retry Pass: Any due subscriber who already has fact-checked rendered HTML
     stored in `digest_runs` (from an earlier transient send failure or daily cap deferral)
     retries sending immediately via Brevo with 0 LLM calls.
  2. Shared Collection ONCE: Builds unified `runtime_manifest.json` and runs
     fetch_feeds, market_data, market_sparkline, article_window, and sports_recap ONCE.
  3. Shared Global Scoring ONCE (`score_shared_pool`): Scores the unified news pool ONCE
     (PII-free), then applies each subscriber's weights, geography, ignore rules, and
     sent_history deterministically in Python (0 LLM calls per user).
  4. Preference-Combo Digest Cache (`digest_cache`): Users sharing the exact same
     `preference_hash` share ONE LLM synthesis + strict numeric fact-check call.
  5. Save-Before-Send + Brevo Delivery: Stores rendered personalized HTML in `digest_runs`
     BEFORE calling Brevo so failed/cap-deferred sends retry later without re-running the LLM.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import traceback
from datetime import datetime, time, timedelta
from pathlib import Path
from typing import Any

import pytz
from dateutil import parser as dateparser

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS_DIR))

from catalog_loader import RUNTIME_MANIFEST_PATH, build_runtime_manifest
from db_store import (
    get_cached_digest_db,
    get_remaining_newsletter_quota_db,
    get_stored_retry_digest_db,
    is_newsletter_already_sent_db,
    prune_old_records_db,
    record_digest_run_db,
    save_cached_digest_db,
)
from generate_digest import generate_for_user
from llm import LLMClient
from market_calendar import is_us_trading_day
from score_articles import score_shared_pool, select_for_user_from_shared
from send_email import render_personalized_digest, send_prebuilt_html_email
from story_history import record_sent_digest
from user_profile import UserProfile, load_users

NY_TZ = pytz.timezone("America/New_York")
DELIVERY_CATCHUP_MINUTES = 720


def _parse_now_utc(now_str: str | None) -> datetime:
    if not now_str:
        return datetime.now(pytz.UTC)
    dt = dateparser.parse(now_str)
    if dt.tzinfo is None:
        return NY_TZ.localize(dt).astimezone(pytz.UTC)
    return dt.astimezone(pytz.UTC)


def _user_local_now(user: UserProfile, now_utc: datetime) -> datetime:
    try:
        tz = pytz.timezone(user.timezone or "America/New_York")
    except Exception:
        tz = NY_TZ
    return now_utc.astimezone(tz)


def check_timezone_due_guard(
    user: UserProfile,
    now_utc: datetime,
    *,
    due_only: bool = True,
    schedule_mode: str = "trading_day_only",
) -> tuple[bool, str, str]:
    """Return `(is_due, reason, local_edition_date)` in the subscriber's own timezone."""
    local_now = _user_local_now(user, now_utc)
    local_date = local_now.date()
    local_date_iso = local_date.isoformat()

    # Check weekday / US market holiday guard
    if user.weekdays_only:
        if local_date.weekday() >= 5:
            return False, f"Skipping: {local_date_iso} is a weekend in {user.timezone}.", local_date_iso
        if user.timezone.startswith("America/") and not is_us_trading_day(local_date):
            return False, f"Skipping: {local_date_iso} is a US market holiday.", local_date_iso

    # Idempotency: never send twice for the same subscriber + local calendar day
    if is_newsletter_already_sent_db(user.user_id, local_date_iso):
        return False, f"Already sent for {local_date_iso}.", local_date_iso

    if not due_only:
        now_ny = now_utc.astimezone(NY_TZ)
        is_edt = bool(now_ny.dst())
        if schedule_mode == "edt_only" and not is_edt:
            return False, "ET is EST (expected EDT).", local_date_iso
        if schedule_mode == "est_only" and is_edt:
            return False, "ET is EDT (expected EST).", local_date_iso
        return True, f"Eligible ({local_date_iso} {local_now.strftime('%H:%M')} {user.timezone}).", local_date_iso

    # Check whether the user's delivery_time_local has arrived (within catch-up window)
    hh, mm = (int(x) for x in user.delivery_time_local.split(":"))
    target_min = hh * 60 + mm
    current_min = local_now.hour * 60 + local_now.minute
    diff = current_min - target_min
    if 0 <= diff <= DELIVERY_CATCHUP_MINUTES:
        return (
            True,
            f"Due now ({local_now.strftime('%H:%M')} >= {user.delivery_time_local} in {user.timezone}).",
            local_date_iso,
        )
    if diff > DELIVERY_CATCHUP_MINUTES:
        return (
            False,
            f"Past catch-up window ({local_now.strftime('%H:%M')} is {diff}m after target {user.delivery_time_local} in {user.timezone}).",
            local_date_iso,
        )
    return (
        False,
        f"Not due yet ({local_now.strftime('%H:%M')} vs target {user.delivery_time_local} in {user.timezone}).",
        local_date_iso,
    )


def _run_step(script_name: str, extra_args: list[str] | None = None) -> None:
    cmd = [sys.executable, "-u", str(SCRIPTS_DIR / script_name)] + (extra_args or [])
    print(f"\n>>> Running {script_name} {' '.join(extra_args or [])}".strip())
    res = subprocess.run(cmd, cwd=str(PROJECT_ROOT))
    if res.returncode != 0:
        raise RuntimeError(f"{script_name} failed with exit code {res.returncode}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Cost-controlled multi-user daily newsletter pipeline")
    parser.add_argument("--from-db", action="store_true", help="Load verified active subscribers from Neon Postgres")
    parser.add_argument("--due-only", action="store_true", help="Only process subscribers whose local delivery time has arrived")
    parser.add_argument("--user-id", type=str, default=None, help="Run for a single subscriber UUID from DB")
    parser.add_argument("--profile", type=str, default=None, help="Single user profile JSON")
    parser.add_argument("--profiles-dir", type=str, default=None, help="Directory of user profile JSONs")
    parser.add_argument("--dry-run", action="store_true", help="Generate preview HTML without sending via Brevo")
    parser.add_argument("--force", action="store_true", help="Bypass schedule, timezone, & holiday guards")
    parser.add_argument("--to", type=str, default=None, help="Optional recipient override for testing")
    parser.add_argument("--now", type=str, default=None, help="Override current UTC/ET time")
    parser.add_argument(
        "--schedule-mode",
        choices=["window", "edt_only", "est_only", "trading_day_only"],
        default="trading_day_only",
    )
    parser.add_argument("--batch-size", type=int, default=60)
    parser.add_argument("--allow-lite-fallback", action="store_true", default=True)
    parser.add_argument("--no-lite-fallback", dest="allow_lite_fallback", action="store_false")
    args = parser.parse_args()

    now_utc = _parse_now_utc(args.now)
    now_ny = now_utc.astimezone(NY_TZ)
    market_slot = "open" if (now_ny.hour > 9 or (now_ny.hour == 9 and now_ny.minute >= 35)) else "premarket"

    rem_quota, total_sent, daily_cap = get_remaining_newsletter_quota_db()
    print(f"Current time (UTC) : {now_utc.strftime('%Y-%m-%d %H:%M:%S UTC')}")
    print(f"Current time (ET)  : {now_ny.strftime('%Y-%m-%d %H:%M:%S %Z')} (market_slot={market_slot})")
    print(f"Brevo quota today  : {total_sent}/{daily_cap} total used ({rem_quota} newsletter slots left)")

    if not args.dry_run and rem_quota <= 0:
        print("Daily newsletter budget exhausted (protecting auth login email reserve). Exiting cleanly.")
        return

    users = load_users(
        profile_path=args.profile,
        profiles_dir=args.profiles_dir,
        from_db=args.from_db,
        user_id=args.user_id,
    )
    print(f"Loaded subscribers : {len(users)}")

    eligible_pairs: list[tuple[UserProfile, str]] = []
    for u in users:
        local_date_iso = _user_local_now(u, now_utc).date().isoformat()
        if args.force:
            print(f"  [FORCE] {u.name} <{u.email}> ({u.newsletter_title}, {u.timezone})")
            eligible_pairs.append((u, local_date_iso))
        else:
            ok, reason, ed_date = check_timezone_due_guard(
                u,
                now_utc,
                due_only=args.due_only,
                schedule_mode=args.schedule_mode,
            )
            print(f"  [GUARD] {u.name}: {reason}")
            if ok:
                eligible_pairs.append((u, ed_date))

    if not eligible_pairs:
        print("No due subscribers at this time. Exiting cleanly (0 LLM calls, code 0).")
        return

    # ------------------------------------------------------------------
    # Step 0: Zero-LLM Retry Pass for stored failed / cap-deferred HTML
    # ------------------------------------------------------------------
    needs_generation: list[tuple[UserProfile, str]] = []
    cap_exhausted = False
    failures = 0

    for u, ed_date in eligible_pairs:
        stored = get_stored_retry_digest_db(u.user_id, ed_date) if (args.from_db or args.user_id) else None
        if stored and stored.get("html_content"):
            print(f"\n[ZERO-LLM RETRY] {u.name} <{u.email}> using stored HTML for {ed_date}")
            if cap_exhausted and not args.dry_run:
                print("  [DEFERRED] Daily Brevo newsletter cap reached; keeping stored HTML for next retry.")
                continue
            res = send_prebuilt_html_email(
                subscriber_id=u.user_id if (args.from_db or args.user_id) else None,
                recipient=args.to or u.email,
                recipient_name=u.name,
                subject=stored["subject"],
                html_content=stored["html_content"],
                edition_date=ed_date,
                dry_run=args.dry_run,
            )
            print(f"  [RETRY RESULT] status={res['status']} id={res.get('id')}")
            record_digest_run_db(
                subscriber_id=u.user_id if (args.from_db or args.user_id) else None,
                edition_date=ed_date,
                preference_hash=u.preference_hash,
                status=res["status"],
                subject=stored["subject"],
                html_content=stored["html_content"],
                word_count=int(stored.get("word_count") or 0),
                fact_check_passed=True,
                provider_message_id=res.get("id"),
                error_message=res.get("error"),
            )
            if res["status"] == "deferred_cap":
                cap_exhausted = True
            elif res["status"] == "failed":
                failures += 1
        else:
            needs_generation.append((u, ed_date))

    if not needs_generation:
        print("\nAll due subscribers handled via stored zero-LLM retries. Done!")
        prune_old_records_db()
        return

    # ------------------------------------------------------------------
    # Step 1: Shared Collection ONCE across remaining due subscribers
    # ------------------------------------------------------------------
    gen_users = [u for u, _ in needs_generation]
    manifest = build_runtime_manifest(gen_users)
    RUNTIME_MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    RUNTIME_MANIFEST_PATH.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(
        f"\nUnified manifest   : {len(manifest['feeds'])} RSS feeds, "
        f"{len(manifest['market_assets'])} market assets, "
        f"{len(manifest['sports_recaps'])} ESPN recap teams"
    )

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

    # ------------------------------------------------------------------
    # Step 2: Check Preference-Combo Cache; Run Shared Global Scoring ONCE
    #         only if at least one preference group is a cache miss!
    # ------------------------------------------------------------------
    in_run_cache: dict[tuple[str, str], dict[str, Any]] = {}
    uncached_users: list[UserProfile] = []

    for u, ed_date in needs_generation:
        cache_key = (ed_date, u.preference_hash)
        if cache_key in in_run_cache:
            continue
        db_hit = get_cached_digest_db(ed_date, u.preference_hash, market_slot) if not args.force else None
        if db_hit:
            in_run_cache[cache_key] = db_hit
            print(f"[CACHE HIT] Reusing DB cached digest for pref_hash={u.preference_hash} ({ed_date}, {market_slot})")
        else:
            uncached_users.append(u)

    shared_client = LLMClient(allow_lite_fallback=args.allow_lite_fallback)
    shared_scored: list[dict[str, Any]] = []
    if uncached_users:
        shared_scored = score_shared_pool(
            uncached_users,
            items,
            batch_size=args.batch_size,
            pace_seconds=4.5,
            allow_lite_fallback=args.allow_lite_fallback,
            edition_date=now_ny.date().isoformat(),
            client=shared_client,
        )

    # ------------------------------------------------------------------
    # Step 3: Per-Preference-Combo Synthesis -> Store HTML Before Send -> Brevo Send
    # ------------------------------------------------------------------
    total_component_hits = 0
    total_component_misses = 0
    for u, ed_date in needs_generation:
        print(f"\n================ SUBSCRIBER: {u.name} <{u.email}> (pref={u.preference_hash}) ================")
        try:
            cache_key = (ed_date, u.preference_hash)
            cached = in_run_cache.get(cache_key)

            if cached:
                print(f"  [DIGEST CACHE HIT] Skipping LLM generation (shared pref_hash={u.preference_hash})")
                payload = {
                    "user": {
                        "id": u.user_id,
                        "name": u.name,
                        "email": u.email,
                        "timezone": u.timezone,
                        "newsletter_title": u.newsletter_title,
                        "manage_token": u.manage_token,
                        "enabled_sections": u.enabled_sections,
                    },
                    "model_used": cached.get("model_used") or "cached",
                    "word_count": int(cached.get("word_count") or 0),
                    "fact_check": cached.get("fact_check_json") or {"passed": True},
                    "digest": cached["digest_json"],
                    "market_data": cached.get("market_data_json") or [],
                }
                fact_report = payload["fact_check"]
                model_used = payload["model_used"]
            else:
                scored = select_for_user_from_shared(u, shared_scored)
                payload, fact_report, model_used = generate_for_user(
                    u,
                    market_data,
                    items_by_id,
                    article_matches,
                    scored["selection"],
                    all_sports_recaps=all_sports_recaps,
                    allow_lite_fallback=args.allow_lite_fallback,
                    edition_date=ed_date,
                    market_slot=market_slot,
                    client=shared_client,
                    use_component_cache=(not args.force),
                )
                cstats = payload.get("component_cache_stats") or {}
                total_component_hits += int(cstats.get("hits", 0))
                total_component_misses += int(cstats.get("misses", 0))
                if fact_report.get("passed"):
                    cached_entry = {
                        "digest_json": payload["digest"],
                        "market_data_json": payload["market_data"],
                        "fact_check_json": fact_report,
                        "word_count": int(payload.get("word_count", 0)),
                        "model_used": model_used,
                    }
                    in_run_cache[cache_key] = cached_entry
                    save_cached_digest_db(
                        edition_date=ed_date,
                        preference_hash=u.preference_hash,
                        market_slot=market_slot,
                        digest_obj=payload["digest"],
                        market_data=payload["market_data"],
                        fact_check=fact_report,
                        word_count=int(payload.get("word_count", 0)),
                        model_used=model_used,
                    )

            if not fact_report.get("passed", False):
                raise RuntimeError(
                    f"Fact-check failed ({fact_report.get('flagged_count')} ungrounded figures); refusing to send."
                )

            # Render & persist HTML BEFORE calling Brevo so failed/deferred sends retry with 0 LLM calls!
            rendered = render_personalized_digest(
                payload,
                target_read_minutes=u.target_read_minutes,
                edition_date=ed_date,
                scheduled_time_local=u.delivery_time_local,
            )
            record_digest_run_db(
                subscriber_id=u.user_id if (args.from_db or args.user_id) else None,
                edition_date=ed_date,
                preference_hash=u.preference_hash,
                status="generated",
                subject=rendered["subject"],
                html_content=rendered["html_content"],
                word_count=int(payload.get("word_count", 0)),
                fact_check_passed=True,
            )

            if cap_exhausted and not args.dry_run:
                print("  [DEFERRED] Daily Brevo cap reached; rendered HTML saved for zero-LLM retry.")
                record_digest_run_db(
                    subscriber_id=u.user_id if (args.from_db or args.user_id) else None,
                    edition_date=ed_date,
                    preference_hash=u.preference_hash,
                    status="deferred_cap",
                    subject=rendered["subject"],
                    html_content=rendered["html_content"],
                    word_count=int(payload.get("word_count", 0)),
                    fact_check_passed=True,
                    error_message="Deferred at Brevo daily newsletter cap (HTML cached for retry).",
                )
                continue

            result = send_prebuilt_html_email(
                subscriber_id=u.user_id if (args.from_db or args.user_id) else None,
                recipient=args.to or u.email,
                recipient_name=u.name,
                subject=rendered["subject"],
                html_content=rendered["html_content"],
                edition_date=ed_date,
                dry_run=args.dry_run,
            )
            print(
                f"[DELIVERY] {u.name}: status={result['status']}, to={result['to']}, "
                f"model={model_used}, words={payload['word_count']}, id={result.get('id')}"
            )

            if result.get("status") == "sent":
                n_rec = record_sent_digest(u.email, payload, fetched_items_by_id=items_by_id)
                print(f"[HISTORY] Recorded {n_rec} sent items for {u.email}")
            elif result.get("status") == "deferred_cap":
                cap_exhausted = True
            elif result.get("status") == "failed":
                failures += 1

            record_digest_run_db(
                subscriber_id=u.user_id if (args.from_db or args.user_id) else None,
                edition_date=ed_date,
                preference_hash=u.preference_hash,
                status=result["status"],
                subject=rendered["subject"],
                html_content=rendered["html_content"],
                word_count=int(payload.get("word_count", 0)),
                fact_check_passed=True,
                provider_message_id=result.get("id"),
                error_message=result.get("error"),
            )
        except Exception as exc:
            failures += 1
            print(f"[ERROR] Failed for {u.name} <{u.email}>: {exc}", file=sys.stderr)
            traceback.print_exc()
            record_digest_run_db(
                subscriber_id=u.user_id if (args.from_db or args.user_id) else None,
                edition_date=ed_date,
                preference_hash=u.preference_hash,
                status="failed",
                subject=f"{u.newsletter_title} — Failed",
                html_content=None,
                fact_check_passed=False,
                error_message=str(exc),
            )

    print(
        f"\n[TOKEN SUMMARY] {shared_client.format_usage_summary()} | "
        f"component_cache={total_component_hits} hits / {total_component_misses} misses"
    )
    prune_old_records_db()

    if failures and failures == len(eligible_pairs):
        sys.exit(1)


if __name__ == "__main__":
    main()
