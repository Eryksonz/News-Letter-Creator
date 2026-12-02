"""Cross-issue sent-story history & deduplication helper.

Stores recently sent stories in data/sent_history.json (per recipient email) so
follow-up writeups or republished articles of the exact same event are not
repeated across consecutive issues.

On GitHub Actions, data/sent_history.json is restored and saved between runs via
actions/cache (rolling key `digest-history-<run_id>`), requiring no git commits
or external database.
"""

from __future__ import annotations

import difflib
import json
import re
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import pytz

from db_store import has_postgres, load_sent_history_db, record_sent_history_db

PROJECT_ROOT = Path(__file__).resolve().parents[1]
HISTORY_PATH = PROJECT_ROOT / "data" / "sent_history.json"
NY_TZ = pytz.timezone("America/New_York")
DEFAULT_RETENTION_DAYS = 10

_STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in",
    "into", "is", "it", "of", "on", "or", "s", "the", "to", "with", "after",
    "over", "amid", "as", "new", "says", "say", "report", "reports", "us",
    "u", "stocks", "shares", "market", "markets", "news", "update", "today",
    "week", "day", "month", "year", "first", "more", "most", "top", "big",
    "high", "low", "up", "down", "back", "out", "about", "could", "will",
    "may", "would", "should", "than", "that", "this", "their", "its", "his",
    "her", "who", "how", "why", "what", "when", "where",
}

_SYNONYMS = {
    "equities": "stocks",
    "shares": "stocks",
    "tech": "technology",
    "rallies": "rebound",
    "rally": "rebound",
    "rebounds": "rebound",
    "surges": "surge",
    "jumps": "surge",
    "climbs": "rise",
    "gains": "rise",
    "drops": "fall",
    "tumbles": "fall",
    "slides": "fall",
    "slips": "fall",
    "hires": "hire",
    "hired": "hire",
    "names": "hire",
    "named": "hire",
    "buys": "buy",
    "acquires": "buy",
    "acquire": "buy",
    "acquisition": "buy",
    "overseas": "foreign",
}


def _norm_link(url: str | None) -> str:
    if not url:
        return ""
    return url.strip().split("?")[0].rstrip("/").lower()


def _strip_publisher_suffix(title: str, publisher: str | None = None) -> str:
    t = (title or "").strip()
    if publisher:
        suf = f" - {publisher}"
        if t.lower().endswith(suf.lower()):
            t = t[: -len(suf)].strip()
    elif " - " in t:
        head, tail = t.rsplit(" - ", 1)
        if len(tail.split()) <= 4 and len(head) >= 20:
            t = head.strip()
    return t


def content_tokens(text: str) -> set[str]:
    words = re.findall(r"[a-z0-9]+", (text or "").lower())
    out: set[str] = set()
    for w in words:
        w = _SYNONYMS.get(w, w)
        if len(w) > 2 and w not in _STOPWORDS:
            out.add(w)
    return out


def entity_tokens(text: str) -> set[str]:
    """Extract likely proper-noun / distinctive entity tokens (names, companies, places)."""
    toks: set[str] = set()
    for m in re.finditer(r"\b([A-Z][a-zA-Z0-9]{2,}|[A-Z]{2,})\b", text or ""):
        w = m.group(1).lower()
        if w not in _STOPWORDS and len(w) >= 3:
            toks.add(_SYNONYMS.get(w, w))
    return toks


def _load_raw(path: Path = HISTORY_PATH) -> dict[str, list[dict[str, Any]]]:
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return data
    except Exception:
        pass
    return {}


def _prune(entries: list[dict[str, Any]], days: int = DEFAULT_RETENTION_DAYS) -> list[dict[str, Any]]:
    cutoff = (datetime.now(NY_TZ).date() - timedelta(days=days)).isoformat()
    kept = []
    seen_keys: set[tuple[str, str]] = set()
    for e in entries:
        sd = str(e.get("sent_date") or "")
        if sd and sd < cutoff:
            continue
        k = (e.get("id") or "", (e.get("headline") or "").lower().strip())
        if k in seen_keys:
            continue
        seen_keys.add(k)
        kept.append(e)
    return kept


def load_recent_history(
    user_email: str,
    days: int = DEFAULT_RETENTION_DAYS,
    path: Path = HISTORY_PATH,
) -> list[dict[str, Any]]:
    key = (user_email or "").strip().lower()
    if has_postgres():
        db_entries = load_sent_history_db(key, days=days)
        return [
            {
                "sent_date": e.get("date", ""),
                "section": "db",
                "id": "",
                "link": _norm_link(e.get("link")),
                "headline": e.get("title", ""),
                "orig_title": e.get("title", ""),
                "ticker": "",
            }
            for e in db_entries
        ]
    raw = _load_raw(path)
    return _prune(raw.get(key, []), days=days)


def record_sent_digest(
    user_email: str,
    payload: dict[str, Any],
    fetched_items_by_id: dict[str, dict[str, Any]] | None = None,
    days: int = DEFAULT_RETENTION_DAYS,
    path: Path = HISTORY_PATH,
) -> int:
    """Append all stories/events/movers/sports from a delivered digest into sent_history.json."""
    key = (user_email or "").strip().lower()
    if not key:
        return 0
    sent_date = datetime.now(NY_TZ).date().isoformat()
    digest = payload.get("digest") or {}
    items_map = fetched_items_by_id or {}

    new_entries: list[dict[str, Any]] = []

    def _add(section: str, obj: dict[str, Any] | None) -> None:
        if not isinstance(obj, dict):
            return
        aid = obj.get("id") or obj.get("article_id") or ""
        src_item = items_map.get(aid, {})
        headline = obj.get("headline") or obj.get("event_title") or obj.get("company") or ""
        orig_title = src_item.get("title") or ""
        link = obj.get("link") or src_item.get("link") or ""
        if not (aid or headline or link):
            return
        new_entries.append({
            "sent_date": sent_date,
            "section": section,
            "id": aid,
            "link": _norm_link(link),
            "headline": headline.strip(),
            "orig_title": _strip_publisher_suffix(orig_title),
            "ticker": (obj.get("ticker") or "").strip().upper(),
        })

    for ev in digest.get("economic_events") or []:
        _add("economic_events", ev)
    for st in digest.get("stories") or []:
        _add("stories", st)
    if digest.get("stock_of_the_day"):
        _add("stock_of_the_day", digest["stock_of_the_day"])
    for mv in digest.get("other_movers") or []:
        _add("other_movers", mv)
    sp = digest.get("sports") or {}
    for item in sp.get("team_news") or sp.get("texans_astros") or []:
        _add("sports_team_news", item)
    for item in sp.get("team_sales") or []:
        _add("sports_team_sales", item)
    for item in digest.get("misc_items") or []:
        _add("misc", item)

    if has_postgres():
        record_sent_history_db(
            key,
            [{"title": e["headline"] or e["orig_title"], "link": e["link"]} for e in new_entries],
        )

    raw = _load_raw(path)
    merged = _prune(raw.get(key, []) + new_entries, days=days)
    raw[key] = merged
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(raw, indent=2, ensure_ascii=False), encoding="utf-8")
    return len(new_entries)


def is_duplicate_of_history(item: dict[str, Any], history_entries: list[dict[str, Any]]) -> tuple[bool, str]:
    """Return (True, matched_headline) if candidate `item` duplicates a recently sent story."""
    if not history_entries:
        return False, ""

    c_id = item.get("id") or ""
    c_link = _norm_link(item.get("link"))
    pub = (item.get("source") or {}).get("publisher")
    c_title_raw = _strip_publisher_suffix(item.get("title") or "", pub)
    c_title = c_title_raw.lower()
    c_toks = content_tokens(c_title_raw)
    c_ents = entity_tokens(c_title_raw)

    for h in history_entries:
        h_headline = h.get("headline") or ""
        h_orig = h.get("orig_title") or ""
        if c_id and h.get("id") and c_id == h["id"]:
            return True, h_headline or h_orig
        if c_link and h.get("link") and c_link == h["link"]:
            return True, h_headline or h_orig

        for ref_raw in (h_headline, h_orig):
            if not ref_raw:
                continue
            ref_l = ref_raw.lower()
            if difflib.SequenceMatcher(None, c_title, ref_l).ratio() >= 0.62:
                return True, h_headline or ref_raw
            r_toks = content_tokens(ref_raw)
            if c_toks and r_toks:
                shared = c_toks & r_toks
                overlap = len(shared) / min(len(c_toks), len(r_toks))
                if len(shared) >= 3 and overlap >= 0.45:
                    return True, h_headline or ref_raw
            r_ents = entity_tokens(ref_raw)
            if c_ents and r_ents:
                shared_ents = c_ents & r_ents
                # 2+ shared proper nouns/entities (e.g. 'boehly'+'lukoil', 'astros'+'martinez', 'ausmus'+'astros')
                # plus at least one additional content match catches next-day follow-ups cleanly.
                if len(shared_ents) >= 2 and len(c_toks & r_toks) >= 2:
                    return True, h_headline or ref_raw

    return False, ""


def format_history_for_prompt(history_entries: list[dict[str, Any]], max_items: int = 40) -> str:
    """Format recent headlines as a compact block for the LLM scoring prompt."""
    if not history_entries:
        return ""
    recent = history_entries[-max_items:]
    lines = []
    for h in recent:
        hl = h.get("headline") or h.get("orig_title") or ""
        if not hl:
            continue
        sd = h.get("sent_date") or ""
        sec = h.get("section") or ""
        lines.append(f"- [{sd} | {sec}] {hl}")
    return "\n".join(lines)
