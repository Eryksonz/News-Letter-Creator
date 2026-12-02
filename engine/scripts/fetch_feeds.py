"""Stage 1 – Fetch RSS feeds, build fetched_items.json.

Reads config/feeds.yaml from the project root.
Writes data/fetched_items.json at the project root.

Usage:
    python scripts/fetch_feeds.py
    python scripts/fetch_feeds.py --now 2026-11-23T08:30 --dry-run
    python scripts/fetch_feeds.py --debug-sports
"""

import os
import re
import sys
import json
import math
import time
import argparse
import hashlib
import difflib
import datetime
import email.utils
from pathlib import Path

import yaml
import pytz
import requests
import feedparser
from dateutil import parser as dateparser
from dotenv import load_dotenv

# ---------------------------------------------------------------------------
# Bootstrap
# ---------------------------------------------------------------------------
PROJECT_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = PROJECT_ROOT.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
load_dotenv(REPO_ROOT / ".env", override=False)
load_dotenv(PROJECT_ROOT / ".env", override=False)

from market_calendar import prior_trading_day

CONFIG_PATH = PROJECT_ROOT / "config" / "feeds.yaml"
MANIFEST_PATH = PROJECT_ROOT / "data" / "runtime_manifest.json"
OUTPUT_PATH = PROJECT_ROOT / "data" / "fetched_items.json"

NY_TZ = pytz.timezone("America/New_York")
MAX_GOOGLE_NEWS_ITEMS = 40

# Per-feed newest-first caps by category (keeps total pool ~180-210 high-signal
# articles instead of 400+, halving LLM scoring latency and API quota usage while
# keeping every feed represented and prioritizing the freshest stories).
MAX_ITEMS_PER_FEED_BY_CATEGORY = {
    "markets": 12,
    "macro": 12,
    "global": 10,
    "regulatory": 6,
    "energy": 10,
    "power_utilities": 8,
    "geopolitics": 8,
    "energy_deals": 8,
    "deals": 8,
    "ai_tech": 8,
    "ai_infra": 8,
    "ai_deals": 8,
    "sports_texans": 6,
    "sports_astros": 6,
    "sports_deals": 6,
}
DEFAULT_MAX_ITEMS_PER_FEED = 8

# Sports backstop team patterns + outlet allowlist
SPORTS_TEAM_PATTERNS = {
    "sports_texans": re.compile(r"\btexans\b", re.IGNORECASE),
    "sports_astros": re.compile(r"\bastros\b", re.IGNORECASE),
}
DEFAULT_SPORTS_PATTERN = re.compile(r"\b(texans|astros)\b", re.IGNORECASE)

SPORTS_OUTLET_ALLOWLIST = [
    "espn",
    "nfl.com",
    "mlb.com",
    "houston chronicle",
    "the athletic",
    "new york times",
    "nytimes",
    "associated press",
    "ap news",
    "ap",
    "reuters",
    "cbs sports",
    "yahoo sports",
    "sports illustrated",
    "nbc sports",
    "usa today",
    "fox sports",
    "abc13",
    "abc 13",
    "khou",
    "kprc",
    "kens5",
    "kens 5",
]

CONTACT_EMAIL = os.getenv("NEWS_DIGEST_CONTACT") or "news-digest@example.com"
USER_AGENT = f"NewsDigestBot/1.0 (contact: {CONTACT_EMAIL})"

TZINFOS = {
    "EST": -5 * 3600,
    "EDT": -4 * 3600,
    "CST": -6 * 3600,
    "CDT": -5 * 3600,
    "MST": -7 * 3600,
    "MDT": -6 * 3600,
    "PST": -8 * 3600,
    "PDT": -7 * 3600,
    "GMT": 0,
    "UTC": 0,
}

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def load_config():
    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        return yaml.safe_load(f)


def _prior_session_close(now_ny):
    """Most recent 4:00 PM ET on a US trading day (skipping weekends & NYSE holidays)."""
    d = prior_trading_day(now_ny.date())
    return NY_TZ.localize(datetime.datetime.combine(d, datetime.time(16, 0, 0)))


def _lookback_hours(now_ny):
    """Hours since the prior regular-session close + 2-hour buffer (min 24 h)."""
    delta = now_ny - _prior_session_close(now_ny)
    hours = delta.total_seconds() / 3600 + 2
    return max(hours, 24.0)


def _widen_google_news_when(url, lookback_hours):
    """For Google News requests only, widen when:Xd if narrower than lookback."""
    days = max(1, math.ceil(lookback_hours / 24))
    def _repl(m):
        existing = int(m.group(2))
        return f"{m.group(1)}{max(existing, days)}d"
    url = re.sub(r"(when%3A)(\d+)d", _repl, url)
    url = re.sub(r"(when:)(\d+)d", _repl, url)
    return url


def _parse_published(entry):
    """Return a timezone-aware datetime in NY_TZ, or None."""
    raw = entry.get("published") or entry.get("updated")
    if not raw:
        return None
    try:
        dt = email.utils.parsedate_to_datetime(raw)
    except Exception:
        try:
            dt = dateparser.parse(raw, tzinfos=TZINFOS)
        except Exception:
            return None
    if dt is None:
        return None
    if dt.tzinfo is None:
        return NY_TZ.localize(dt)
    return dt.astimezone(NY_TZ)


def _google_news_sort_key(entry):
    """Convert published_parsed to datetime for newest-first sort; undated last."""
    pp = entry.get("published_parsed")
    if pp:
        try:
            return (1, datetime.datetime(*pp[:6]))
        except Exception:
            pass
    return (0, datetime.datetime.min)


def _parse_now_override(now_str):
    if not now_str:
        return datetime.datetime.now(NY_TZ)
    dt = dateparser.parse(now_str, tzinfos=TZINFOS)
    if dt.tzinfo is None:
        return NY_TZ.localize(dt)
    return dt.astimezone(NY_TZ)


def _matches_sports_allowlist(entry):
    """Check entry source or title suffix against the vetted sports outlet allowlist."""
    src = entry.get("source")
    pub = src.get("title", "") if isinstance(src, dict) else ""
    title = entry.get("title", "")
    suffix = title.rsplit(" - ", 1)[-1] if " - " in title else ""
    candidate = f"{pub} | {suffix}".lower()
    for allowed in SPORTS_OUTLET_ALLOWLIST:
        if allowed == "ap":
            if re.search(r"\bap\b", candidate):
                return True
        elif allowed in candidate:
            return True
    return False


# ---------------------------------------------------------------------------
# Feed fetcher (per feed)
# ---------------------------------------------------------------------------

def fetch_feed(feed, cutoff_dt, lookback_hours, debug_sports=False):
    url = feed.get("url", "")
    tier = feed.get("tier", 3)
    name = feed.get("name", "")
    category = feed.get("category", "")
    is_gnews = "news.google.com/rss/search" in url

    req_url = _widen_google_news_when(url, lookback_hours) if is_gnews else url

    try:
        resp = requests.get(req_url, headers={"User-Agent": USER_AGENT}, timeout=20)
        if resp.status_code == 429:
            time.sleep(2)
            resp = requests.get(req_url, headers={"User-Agent": USER_AGENT}, timeout=20)
        resp.raise_for_status()
        parsed = feedparser.parse(resp.content)
    except Exception as e:
        print(f"[ERROR] {name} ({req_url}): {e}", file=sys.stderr)
        return [], False

    entries = parsed.entries
    if is_gnews:
        entries = sorted(entries, key=_google_news_sort_key, reverse=True)

    apply_sports_filter = (
        category.startswith("sports_")
        and category != "sports_deals"
        and name != "MLB.com Astros News"
    )

    if apply_sports_filter:
        pattern = SPORTS_TEAM_PATTERNS.get(category, DEFAULT_SPORTS_PATTERN)
        recent_entries = []
        for entry in entries:
            pub_dt = _parse_published(entry)
            if pub_dt is not None and pub_dt >= cutoff_dt:
                recent_entries.append((entry, pub_dt))

        # Step 1: outlet allowlist
        allowlisted = []
        dropped_outlet = []
        for entry, pub_dt in recent_entries:
            if _matches_sports_allowlist(entry):
                allowlisted.append((entry, pub_dt))
            else:
                dropped_outlet.append(entry.get("title", ""))

        # Step 2: team-name title backstop
        kept_pairs = []
        dropped_title = []
        for entry, pub_dt in allowlisted:
            title = entry.get("title", "")
            if pattern.search(title):
                kept_pairs.append((entry, pub_dt))
            else:
                dropped_title.append(title)

        if debug_sports:
            print(
                f"  [SPORTS FILTER] {name}: raw={len(entries)}, in_window={len(recent_entries)}, "
                f"after_outlet_allowlist={len(allowlisted)}, after_title_filter={len(kept_pairs)}"
            )
            if kept_pairs:
                print(f"    Sample kept titles ({min(5, len(kept_pairs))}):")
                for e, _ in kept_pairs[:5]:
                    print(f"      + {e.get('title', '')}")
            if dropped_outlet:
                print(f"    Sample dropped by outlet allowlist ({min(5, len(dropped_outlet))} of {len(dropped_outlet)}):")
                for t in dropped_outlet[:5]:
                    print(f"      - {t}")
            if dropped_title:
                print(f"    Sample dropped by title filter ({min(5, len(dropped_title))} of {len(dropped_title)}):")
                for t in dropped_title[:5]:
                    print(f"      - {t}")

        if is_gnews:
            kept_pairs = kept_pairs[:MAX_GOOGLE_NEWS_ITEMS]
    else:
        if is_gnews:
            entries = entries[:MAX_GOOGLE_NEWS_ITEMS]
        kept_pairs = []
        for entry in entries:
            pub_dt = _parse_published(entry)
            if pub_dt is None or pub_dt < cutoff_dt:
                continue
            kept_pairs.append((entry, pub_dt))

    # Keep the freshest items per feed up to the category cap
    kept_pairs.sort(key=lambda pair: pair[1], reverse=True)
    feed_cap = MAX_ITEMS_PER_FEED_BY_CATEGORY.get(category, DEFAULT_MAX_ITEMS_PER_FEED)
    if len(kept_pairs) > feed_cap:
        kept_pairs = kept_pairs[:feed_cap]

    items = []
    for entry, pub_dt in kept_pairs:
        if is_gnews:
            src = entry.get("source")
            publisher = src.get("title") if isinstance(src, dict) else None
        else:
            publisher = None

        link = entry.get("link", "")
        stable_id = hashlib.sha256(link.encode("utf-8")).hexdigest()

        items.append({
            "id": stable_id,
            "title": entry.get("title", "").strip(),
            "link": link,
            "source": {"feed": name, "publisher": publisher},
            "category": category,
            "tier": tier,
            "published": pub_dt.isoformat(),
            "snippet": (entry.get("summary", "").strip() or entry.get("description", "").strip()),
        })

    return items, True


# ---------------------------------------------------------------------------
# Cross-feed dedupe
# ---------------------------------------------------------------------------

def _norm_title_for_dedupe(itm):
    """Normalize title for near-duplicate matching; strip Google News trailing publisher suffix."""
    title = (itm.get("title") or "").strip()
    pub = (itm.get("source") or {}).get("publisher")
    if pub:
        suffix = f" - {pub}"
        if title.lower().endswith(suffix.lower()):
            title = title[: -len(suffix)].strip()
    return title.lower()


def dedupe_items(all_items):
    """Near-duplicate merge across feeds. Keep the highest-tier (lowest number)."""
    unique = []
    seen_norm_titles = []
    merged_pairs = []

    for itm in all_items:
        norm_title = _norm_title_for_dedupe(itm)
        match_idx = None
        best_ratio = 0.0
        for idx, kept_norm in enumerate(seen_norm_titles):
            ratio = difflib.SequenceMatcher(None, norm_title, kept_norm).ratio()
            if ratio > 0.85 and ratio > best_ratio:
                match_idx = idx
                best_ratio = ratio
        if match_idx is None:
            unique.append(itm)
            seen_norm_titles.append(norm_title)
        else:
            existing = unique[match_idx]
            if itm["tier"] < existing["tier"]:
                merged_pairs.append((itm, existing, best_ratio))
                unique[match_idx] = itm
                seen_norm_titles[match_idx] = norm_title
            else:
                merged_pairs.append((existing, itm, best_ratio))

    diff_pairs = [p for p in merged_pairs if p[0]["title"] != p[1]["title"]]
    if diff_pairs:
        print(f"\nDedupe merged {len(merged_pairs)} pairs ({len(diff_pairs)} with differing titles). Differing-title examples:")
        for kept, dropped, ratio in diff_pairs[:5]:
            print(f"  [{ratio:.2f}] KEPT (T{kept['tier']} {kept['source']['feed']}): {kept['title']}")
            print(f"         DROP (T{dropped['tier']} {dropped['source']['feed']}): {dropped['title']}\n")
    elif merged_pairs:
        print(f"\nDedupe merged {len(merged_pairs)} exact-title pairs.")

    return unique, len(merged_pairs)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(description="Fetch RSS feeds")
    parser.add_argument(
        "--now",
        type=str,
        default=None,
        help="Override current time in ET (e.g. 2026-11-23T08:30) for testing lookback",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Do not overwrite data/fetched_items.json",
    )
    parser.add_argument(
        "--debug-sports",
        action="store_true",
        help="Print sports filter counts and sample kept/dropped titles",
    )
    args = parser.parse_args()

    if MANIFEST_PATH.is_file():
        manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        feeds = manifest.get("feeds", [])
        # Register dynamic sports team patterns so dynamic teams pass sports filter
        for f in feeds:
            cat = f.get("category", "")
            tname = f.get("team_name")
            if cat.startswith("sports_team_") and tname:
                # Match either full team name or mascot (last word)
                parts = [re.escape(tname)]
                words = tname.split()
                if len(words) >= 2 and len(words[-1]) >= 4:
                    parts.append(re.escape(words[-1]))
                SPORTS_TEAM_PATTERNS[cat] = re.compile(r"\b(" + "|".join(parts) + r")\b", re.IGNORECASE)
    else:
        config = load_config()
        feeds = config.get("feeds", [])

    now_ny = _parse_now_override(args.now)
    prior_close = _prior_session_close(now_ny)
    lb_hours = _lookback_hours(now_ny)
    cutoff_dt = now_ny - datetime.timedelta(hours=lb_hours)
    gnews_days = max(1, math.ceil(lb_hours / 24))

    print(f"Now (ET)         : {now_ny.isoformat()}")
    print(f"Prior close (ET) : {prior_close.isoformat()}")
    print(f"Lookback         : {lb_hours:.1f} h (cutoff {cutoff_dt.isoformat()})")
    print(f"Google News when : {gnews_days}d (or 7d if feed configured >=7d)")

    all_items = []
    feed_status = []

    for feed in feeds:
        name = feed.get("name", "")
        items, ok = fetch_feed(feed, cutoff_dt, lb_hours, debug_sports=args.debug_sports)
        feed_status.append((name, len(items), ok))
        all_items.extend(items)

    before = len(all_items)
    deduped, merged_count = dedupe_items(all_items)
    after = len(deduped)
    print(f"Total items before dedupe: {before}")
    print(f"Merged pairs: {merged_count}")
    print(f"Total items after  dedupe: {after}")

    print("\nFeed status:")
    for name, cnt, ok in feed_status:
        flag = "OK" if (ok and cnt > 0) else ("FAILED" if not ok else "ZERO")
        print(f"  {name}: {cnt} items [{flag}]")

    failed = [n for n, _, ok in feed_status if not ok]
    zero = [n for n, c, ok in feed_status if ok and c == 0]
    if failed:
        print(f"\nFailed feeds ({len(failed)}): {', '.join(failed)}")
    if zero:
        print(f"Zero-item feeds ({len(zero)}): {', '.join(zero)}")

    if args.dry_run:
        print("\n--dry-run set; skipped writing fetched_items.json")
    else:
        OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
        with open(OUTPUT_PATH, "w", encoding="utf-8") as out:
            json.dump(deduped, out, indent=2)
        print(f"\nWrote {after} items to {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
