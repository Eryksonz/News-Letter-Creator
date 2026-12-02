"""Feed checker – prints a table of all feeds with status, entry counts, freshness.

Reads config/feeds.yaml from the project root.
"""

import os
import email.utils
import datetime
from pathlib import Path

import yaml
import pytz
import requests
import feedparser
from dateutil import parser as dateparser
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env")

CONFIG_PATH = PROJECT_ROOT / "config" / "feeds.yaml"
NY_TZ = pytz.timezone("America/New_York")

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


def load_config():
    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        return yaml.safe_load(f)


def parse_pub_date(raw):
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


def check_feed(feed):
    url = feed.get("url")
    name = feed.get("name", "")
    try:
        resp = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=20)
        status_code = resp.status_code
        resp.raise_for_status()
        parsed = feedparser.parse(resp.content)
    except Exception as e:
        print(f"{name}\t{url}\tERROR: {e}\t0\t-\tERROR")
        return

    total = len(parsed.entries)
    recent = 0
    newest = None
    now_ny = datetime.datetime.now(NY_TZ)

    for entry in parsed.entries:
        pub_str = entry.get("published") or entry.get("updated")
        dt = parse_pub_date(pub_str)
        if dt is None:
            continue
        if (now_ny - dt).total_seconds() <= 86400:
            recent += 1
        if newest is None or dt > newest:
            newest = dt

    newest_str = newest.strftime("%Y-%m-%d %H:%M %Z") if newest else "-"

    flags = []
    if recent == 0:
        flags.append("ZERO_RECENT")
    if newest and (now_ny - newest).days > 7:
        flags.append("STALE")

    flag_str = ",".join(flags) if flags else ""
    print(f"{name}\t{status_code}\t{total} entries\t{recent} recent\t{newest_str}\t{flag_str}")


def main():
    config = load_config()
    feeds = config.get("feeds", [])
    print(f"Checking {len(feeds)} feeds...\n")
    print("NAME\tSTATUS\tTOTAL\tRECENT(24h)\tNEWEST\tFLAGS")
    print("-" * 100)
    for feed in feeds:
        check_feed(feed)


if __name__ == "__main__":
    main()
