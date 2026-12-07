"""Stage 4 – Multi-user digest generation, selective full-text fetch, fact check, and HTML rendering.

Preserves newsletterv1's sharp editorial style and strict numeric fact-checking while
tailoring markets, commodities, topics, sports teams/recaps, and misc/culture sections per user.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, List, Optional
from urllib.parse import urlparse

import pandas as pd
import pytz
import requests
import trafilatura
import yfinance as yf
from dotenv import load_dotenv
from googlenewsdecoder import gnewsdecoder
from pydantic import BaseModel, Field

PROJECT_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = PROJECT_ROOT.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
load_dotenv(REPO_ROOT / ".env", override=False)
load_dotenv(PROJECT_ROOT / ".env", override=False)

from catalog_loader import load_catalog
from fact_check import check_digest, extract_digest_text_sections
from llm import LLMClient, get_digest_model, get_provider
from market_sparkline import generate_stock_chart
from render_email import render_digest_html
from user_profile import UserProfile, load_user

NY_TZ = pytz.timezone("America/New_York")
CONTACT_EMAIL = os.getenv("NEWS_DIGEST_CONTACT") or "news-digest@example.com"

MARKET_PATH = PROJECT_ROOT / "data" / "market_data.json"
ITEMS_PATH = PROJECT_ROOT / "data" / "fetched_items.json"
MATCHES_PATH = PROJECT_ROOT / "data" / "article_matches.json"
SELECTION_PATH = PROJECT_ROOT / "data" / "scored_selection.json"
RECAPS_PATH = PROJECT_ROOT / "data" / "sports_recaps.json"
DIGEST_JSON_PATH = PROJECT_ROOT / "data" / "digest.json"
OUTPUT_DIR = PROJECT_ROOT / "output"

PAYWALLED_DOMAINS = {
    "ft.com", "wsj.com", "bloomberg.com", "marketwatch.com", "barrons.com",
    "nytimes.com", "theathletic.com", "economist.com", "naturalgasintel.com",
    "hartenergy.com", "reuters.com", "houstonchronicle.com",
}

BROWSER_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
MAX_FULLTEXT_CHARS = 1800
FULLTEXT_BUDGET_STORY = 1800
FULLTEXT_BUDGET_ECON = 1400
FULLTEXT_BUDGET_SHORT = 800
FULLTEXT_BUDGET_MOVER = 450
MARKET_ARTICLES_CAP = 4
MARKET_SNIPPET_CHARS = 260
# In-process full-text scrape cache so multiple preference groups never re-fetch the same URL
_FULLTEXT_CACHE: dict[str, tuple[str, str, str]] = {}


# ---------------------------------------------------------------------------
# Structured LLM output schema
# ---------------------------------------------------------------------------

class CommodityCauseItem(BaseModel):
    name: str = Field(description="Exact commodity/asset name from input commodities_needing_notes")
    cause_note: str = Field(
        description="1-2 crisp sentences naming the specific catalyst from ARTICLES_IN_WINDOW, "
        "or 'No clear catalyst reported overnight.' if articles do not explain the move."
    )
    potential_reason: str = Field(
        description="Non-empty 1-2 sentence hypothesis whenever cause_note is 'No clear catalyst reported overnight.' "
        "grounded ONLY in broader supplied overnight market context with ZERO invented numbers. Return '' otherwise."
    )


class EconomicEventItem(BaseModel):
    idx: int = Field(ge=1)
    region_tag: str = Field(description="Short region/body label, e.g. 'US', 'EU / ECB', 'Japan / BOJ', 'Global'")
    event_title: str = Field(description="Short, punchy factual title")
    summary: str = Field(description="1-2 tight sentences leading with the exact figure, rate decision, or policy action")
    market_impact: str = Field(description="1-2 direct sentences on the concrete market or sector knock-on effect")


class DigestStoryItem(BaseModel):
    idx: int = Field(ge=1)
    headline: str = Field(description="Tight, factual headline")
    summary: str = Field(description="2-3 short, fact-dense sentences: what happened, who moved, concrete numbers/drivers")
    analysis: str = Field(
        description="4-5 thorough, sharp, plain-English sentences explaining why this happened, its significance, "
        "mechanism, and concrete second-order effects (zero clichés, zero unstated numbers)"
    )


class FeaturedStockItem(BaseModel):
    company: str
    ticker: str = Field(default="")
    headline: str
    summary: str = Field(description="2-3 crisp sentences: catalyst and exact reported share move/numbers")
    analysis: str = Field(description="2 sharp sentences on why it matters for the business or sector")


class OtherMoverItem(BaseModel):
    idx: int = Field(ge=1)
    company: str
    ticker: str = Field(default="")
    note: str = Field(description="1 crisp sentence: share move + concrete catalyst (ONLY supplied figures)")


class DigestSportsItem(BaseModel):
    idx: int = Field(ge=1)
    headline: str
    summary: str = Field(description="1-2 crisp sentences stating the move and names")
    analysis: str = Field(description="1-2 direct sentences on the practical roster/front-office/ownership impact")


class GameRecapItem(BaseModel):
    team: str = Field(description="Exact team name from input team_game_recaps")
    recap: str = Field(
        description="Tight digest: final score and record, top performers from box score, 1-2 sentences on how the game was decided."
    )


class DigestMiscItem(BaseModel):
    idx: int = Field(ge=1)
    category: str = Field(description="Short category label, e.g. 'Music', 'Movies & TV', 'Gaming', 'Science & Space'")
    headline: str
    summary: str = Field(description="2 crisp sentences on the release, announcement, or development")
    takeaway: str = Field(description="1 sharp sentence on why fans or the industry care")


class DigestLLMOutput(BaseModel):
    indexes_cause_note: str = Field(
        default="",
        description="One combined ~2-sentence note explaining what moved the user's tracked equity indexes overnight, "
        "grounded ONLY in indexes_articles_in_window (or '' if no indexes requested).",
    )
    commodity_notes: List[CommodityCauseItem] = Field(default_factory=list)
    economic_events: List[EconomicEventItem] = Field(default_factory=list)
    stories: List[DigestStoryItem] = Field(default_factory=list)
    stock_of_the_day: Optional[FeaturedStockItem] = Field(default=None)
    other_movers: List[OtherMoverItem] = Field(default_factory=list)
    sports_team_news: List[DigestSportsItem] = Field(default_factory=list)
    sports_team_sales: List[DigestSportsItem] = Field(default_factory=list)
    game_recaps: List[GameRecapItem] = Field(default_factory=list)
    misc_items: List[DigestMiscItem] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _is_paywalled(url: str, feed_name: str = "", publisher: str | None = None) -> bool:
    host = (urlparse(url).netloc or "").lower().removeprefix("www.")
    for dom in PAYWALLED_DOMAINS:
        if host == dom or host.endswith("." + dom):
            return True
    pub_l = f"{feed_name} {publisher or ''}".lower()
    return any(
        k in pub_l
        for k in (
            "financial times", "wall street journal", "wsj", "bloomberg", "barron",
            "the athletic", "new york times", "houston chronicle", "reuters",
        )
    )


def fetch_full_text_if_allowed(article: dict[str, Any]) -> tuple[str, str, str]:
    url = article.get("link", "")
    src = article.get("source") or {}
    if not url:
        return "", "no_url", url
    if url in _FULLTEXT_CACHE:
        return _FULLTEXT_CACHE[url]
    if _is_paywalled(url, src.get("feed", ""), src.get("publisher")):
        res = ("", "skipped_paywalled", url)
        _FULLTEXT_CACHE[url] = res
        return res

    resolved_url = url
    host = (urlparse(url).netloc or "").lower().removeprefix("www.")
    if host == "news.google.com":
        try:
            dec = gnewsdecoder(url)
            if dec.get("success") and dec.get("decoded_url"):
                resolved_url = dec["decoded_url"]
            else:
                res = ("", "gnews_decode_failed", url)
                _FULLTEXT_CACHE[url] = res
                return res
        except Exception as e:
            res = ("", f"gnews_decode_{type(e).__name__}", url)
            _FULLTEXT_CACHE[url] = res
            return res
        if _is_paywalled(resolved_url, src.get("feed", ""), src.get("publisher")):
            res = ("", "skipped_paywalled", resolved_url)
            _FULLTEXT_CACHE[url] = res
            return res

    try:
        resp = requests.get(resolved_url, headers={"User-Agent": BROWSER_UA}, timeout=15)
        if resp.status_code != 200:
            res = ("", f"http_{resp.status_code}", resolved_url)
            _FULLTEXT_CACHE[url] = res
            return res
        extracted = trafilatura.extract(resp.text, include_comments=False, include_tables=False)
        if extracted and extracted.strip():
            res = (
                extracted.strip()[:MAX_FULLTEXT_CHARS],
                f"fetched_{min(len(extracted.strip()), MAX_FULLTEXT_CHARS)}c",
                resolved_url,
            )
            _FULLTEXT_CACHE[url] = res
            return res
        res = ("", "empty_extract", resolved_url)
        _FULLTEXT_CACHE[url] = res
        return res
    except Exception as e:
        res = ("", f"error_{type(e).__name__}", resolved_url)
        _FULLTEXT_CACHE[url] = res
        return res


def _fetch_verified_stock_quote(ticker: str | None) -> dict[str, Any] | None:
    if not ticker or not ticker.isascii():
        return None
    sym = ticker.strip().upper()
    if not sym or len(sym) > 8:
        return None
    try:
        end_dt = datetime.now(NY_TZ).date() + timedelta(days=1)
        start_dt = end_dt - timedelta(days=7)
        df = yf.download(sym, start=start_dt.strftime("%Y-%m-%d"), end=end_dt.strftime("%Y-%m-%d"), interval="1d", progress=False)
        if df.empty:
            return None
        if isinstance(df.columns, pd.MultiIndex):
            df.columns = df.columns.get_level_values(0)
        df = df.dropna(subset=["Open", "Close"])
        if len(df) < 2:
            return None
        prev_close = float(df.iloc[-2]["Close"])
        latest_open = float(df.iloc[-1]["Open"])
        latest_close = float(df.iloc[-1]["Close"])
        if prev_close <= 0:
            return None
        pct_vs_prev = ((latest_close - prev_close) / prev_close) * 100.0
        return {
            "ticker": sym,
            "close_price": round(prev_close, 2),
            "open_price": round(latest_open, 2),
            "latest_price": round(latest_close, 2),
            "abs_change": round(latest_close - prev_close, 2),
            "change_pct": round(pct_vs_prev, 2),
        }
    except Exception:
        return None


def _filter_market_data_for_user(user: UserProfile, all_market_data: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Keep only the market indexes and commodities this user selected (preserving catalog order)."""
    cat_assets = load_catalog().get("market_assets", [])
    id_to_ticker = {a["id"].lower(): a["ticker"].upper() for a in cat_assets}
    name_to_ticker = {a["name"].lower(): a["ticker"].upper() for a in cat_assets}

    wanted_tickers: set[str] = set()
    for tok in user.selected_indexes + user.selected_commodities:
        low = str(tok).strip().lower()
        up = str(tok).strip().upper()
        if low in id_to_ticker:
            wanted_tickers.add(id_to_ticker[low])
        elif low in name_to_ticker:
            wanted_tickers.add(name_to_ticker[low])
        else:
            wanted_tickers.add(up)

    if not wanted_tickers:
        return []
    return [m for m in all_market_data if str(m.get("ticker", "")).upper() in wanted_tickers]


def _filter_recaps_for_user(user: UserProfile, all_recaps: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    if not user.include_game_recaps or not user.sports_teams or not all_recaps:
        return []
    out = []
    wanted_low = [t.lower() for t in user.sports_teams]
    for team_name, recap in all_recaps.items():
        tl = team_name.lower()
        if any(w == tl or w in tl or tl in w for w in wanted_low):
            out.append(recap)
    return out


def _build_digest_system_prompt(user: UserProfile) -> str:
    topic_list = ", ".join(t["name"] for t in user.topics)
    return f"""Write a crisp daily briefing focused on: {topic_list} (~{user.target_read_minutes}-min read).

STYLE (FT precision + Axios punchiness — ZERO AI SLOP):
- Lead immediately with the concrete actor, fact, and supplied number using active verbs.
- In `analysis` and `market_impact`, explain the real mechanism or direct second-order effect—never repeat the summary.
- BANNED CLICHÉS: "underscores", "highlights the intersection", "complex backdrop", "broader macroeconomic pressures", "critical threshold", "notable", "signal strategic shifts", "closely watched", "investors should monitor", "observers will be watching", "analysts will monitor", "stakeholders must track", "market participants should watch", "crucial for", "pivotal", "delve", "landscape", "navigating", "robust", "tapestry", "heightened volatility", "in the near term", "remains to be seen".

STRICT NUMERIC GROUNDING (VIOLATIONS FAIL THE PIPELINE):
1. ONLY use numbers, prices, dollar amounts, and percentages explicitly present in the supplied JSON inputs. Never invent or pull any number from memory.
2. `indexes_cause_note`: 1–2 sentences from `indexes_articles_in_window` (or "No clear catalyst reported overnight.", or "" if `indexes_articles_in_window` is omitted).
3. `commodities_needing_notes`: if its articles explain the move, write 1–2 sentences in `cause_note` and `potential_reason=""`. Otherwise set `cause_note="No clear catalyst reported overnight."` and write 1–2 grounded sentences in `potential_reason` with ZERO invented numbers.
4. ONLY populate fields whose corresponding input key is present in the JSON below; return empty lists / null / "" for omitted input keys."""


def _source_label(item: dict[str, Any]) -> str:
    src = item.get("source") or {}
    return src.get("publisher") or src.get("feed") or "Source"


def _word_count(digest: dict[str, Any]) -> int:
    sections = extract_digest_text_sections(digest)
    return sum(len(txt.split()) for _, txt in sections)


def _compact_article_input(item: dict[str, Any], *, idx: int | None = None, extra: dict[str, Any] | None = None, max_fulltext: int = FULLTEXT_BUDGET_STORY) -> dict[str, Any]:
    """Build a lean, zero-bloat article dict for LLM input (omits empty fields)."""
    out: dict[str, Any] = {}
    if idx is not None:
        out["idx"] = idx
    if extra:
        for k, v in extra.items():
            if v not in (None, ""):
                out[k] = v
    out["source"] = _source_label(item)
    out["title"] = (item.get("title") or "").strip()
    snip = (item.get("snippet") or "").strip()
    ft = (item.get("full_text") or "").strip()
    if ft:
        out["full_text"] = ft[:max_fulltext]
        # Avoid sending duplicate snippet if full_text already starts with the same lead
        if snip and snip[:60].lower() not in ft[:300].lower():
            out["snippet"] = snip[:300]
    elif snip:
        out["snippet"] = snip[:450]
    return out


def generate_for_user(
    user: UserProfile,
    all_market_data: list[dict[str, Any]],
    items_by_id: dict[str, dict[str, Any]],
    article_matches: dict[str, list[str]],
    selection: dict[str, Any],
    all_sports_recaps: dict[str, dict[str, Any]] | None = None,
    allow_lite_fallback: bool = True,
    *,
    edition_date: str | None = None,
    market_slot: str = "default",
    client: LLMClient | None = None,
    use_component_cache: bool = True,
) -> tuple[dict[str, Any], dict[str, Any], str]:
    enabled_sections = set(user.enabled_sections)
    user_market_data = _filter_market_data_for_user(user, all_market_data)
    small_thresh = user.small_move_threshold_pct
    ed_date = edition_date or datetime.now(NY_TZ).date().isoformat()

    # Load shared fact-checked component cache for today (1 query per run, RAM-memoized)
    card_cache: dict[tuple[str, str], dict[str, Any]] = {}
    if use_component_cache:
        try:
            from db_store import load_story_cards_db

            card_cache = load_story_cards_db(ed_date)
        except Exception:
            card_cache = {}

    cache_hits = 0
    cache_misses = 0

    # --- 1. Indexes cause note ---
    index_tickers = sorted(
        str(m.get("ticker") or m.get("name") or "").upper()
        for m in user_market_data
        if m.get("group") == "index"
    )
    has_indexes = bool(index_tickers)
    indexes_cache_key = f"{','.join(index_tickers)}:{market_slot}" if has_indexes else ""
    cached_indexes_note: str | None = None
    indexes_articles: list[dict[str, Any]] = []

    if "price_changes" in enabled_sections and has_indexes:
        hit = card_cache.get(("indexes", indexes_cache_key))
        if hit and isinstance(hit.get("indexes_cause_note"), str):
            cached_indexes_note = hit["indexes_cause_note"]
            cache_hits += 1
        else:
            cache_misses += 1
            seen_idx: set[str] = set()
            for m in user_market_data:
                if m.get("group") == "index":
                    for aid in article_matches.get(m["name"], []):
                        if aid not in seen_idx and aid in items_by_id:
                            seen_idx.add(aid)
                            indexes_articles.append(items_by_id[aid])
            indexes_articles = indexes_articles[:MARKET_ARTICLES_CAP]

    # --- 2. Commodity cause notes (deterministic small-move + shared component cache) ---
    deterministic_commodity_notes: dict[str, str] = {}
    cached_commodity_notes: dict[str, dict[str, str]] = {}
    commodities_needing_notes: list[dict[str, Any]] = []
    supplied_articles: list[dict[str, Any]] = list(indexes_articles)

    if "price_changes" in enabled_sections:
        for m in user_market_data:
            if m.get("group") != "commodity":
                continue
            cname = m["name"]
            if not m.get("data_ok"):
                deterministic_commodity_notes[cname] = ""
                continue
            pct = m.get("change_pct")
            if pct is not None and abs(float(pct)) < small_thresh:
                deterministic_commodity_notes[cname] = "Little changed."
                continue

            ckey = f"{cname.lower()}:{market_slot}"
            hit = card_cache.get(("commodity", ckey))
            if hit and isinstance(hit.get("cause_note"), str):
                cached_commodity_notes[cname] = {
                    "cause_note": hit["cause_note"],
                    "potential_reason": str(hit.get("potential_reason") or ""),
                }
                cache_hits += 1
                continue

            cache_misses += 1
            aids = [aid for aid in article_matches.get(cname, []) if aid in items_by_id]
            arts = [items_by_id[aid] for aid in aids[:MARKET_ARTICLES_CAP]]
            supplied_articles.extend(arts)
            commodities_needing_notes.append({
                "name": cname,
                "ticker": m.get("ticker"),
                "open_price": m.get("open_price"),
                "abs_change": m.get("abs_change"),
                "change_pct": m.get("change_pct"),
                "articles_in_window": [
                    {
                        "title": a.get("title", ""),
                        "source": _source_label(a),
                        "snippet": (a.get("snippet", "") or "")[:MARKET_SNIPPET_CHARS],
                    }
                    for a in arts
                ],
            })

    # --- 3. Partition all selected items into cached vs. uncached ---
    selected_econ = list(selection.get("economic_events", []))[: user.max_economic_events] if "economic_events" in enabled_sections else []
    selected_stories = list(selection.get("main_stories", []))[: user.max_stories] if "stories" in enabled_sections else []
    featured_stock_raw = selection.get("stock_of_the_day") if "stock_of_the_day" in enabled_sections else None
    other_movers_raw = list(selection.get("other_movers", []))[: user.other_movers_max] if "stock_of_the_day" in enabled_sections else []
    qual_sports = list(selection.get("sports_team_news") or selection.get("sports_texans_astros") or []) if "sports" in enabled_sections else []
    qual_sales = list(selection.get("sports_team_sales", [])) if "sports" in enabled_sections else []
    qual_misc = list(selection.get("misc_items", [])) if "misc" in enabled_sections else []
    user_recaps = _filter_recaps_for_user(user, all_sports_recaps or {}) if "sports" in enabled_sections else []

    def _partition(card_type: str, items: list[dict[str, Any]]) -> tuple[dict[str, dict[str, Any]], list[dict[str, Any]]]:
        nonlocal cache_hits, cache_misses
        hits: dict[str, dict[str, Any]] = {}
        misses: list[dict[str, Any]] = []
        for it in items:
            cid = str(it.get("id") or "")
            hit = card_cache.get((card_type, cid)) if cid else None
            if hit:
                hits[cid] = hit
                cache_hits += 1
            else:
                misses.append(it)
                cache_misses += 1
        return hits, misses

    cached_econ_map, uncached_econ_raw = _partition("econ", selected_econ)
    cached_story_map, uncached_stories_raw = _partition("story", selected_stories)
    cached_mover_map, uncached_movers_raw = _partition("mover", other_movers_raw)
    cached_sports_map, uncached_sports_raw = _partition("sports", qual_sports)
    cached_sales_map, uncached_sales_raw = _partition("sales", qual_sales)
    cached_misc_map, uncached_misc_raw = _partition("misc", qual_misc)

    cached_recap_map: dict[str, dict[str, Any]] = {}
    uncached_recaps: list[dict[str, Any]] = []
    for rc in user_recaps:
        tkey = str(rc.get("team") or "").strip().lower()
        hit = card_cache.get(("recap", tkey)) if tkey else None
        if hit and hit.get("recap"):
            cached_recap_map[tkey] = hit
            cache_hits += 1
        else:
            uncached_recaps.append(rc)
            cache_misses += 1

    cached_sotd: dict[str, Any] | None = None
    uncached_sotd_raw: dict[str, Any] | None = None
    stock_quote: dict[str, Any] | None = None
    if isinstance(featured_stock_raw, dict):
        sotd_id = str(featured_stock_raw.get("id") or "")
        hit = card_cache.get(("sotd", sotd_id)) if sotd_id else None
        if hit and hit.get("headline"):
            cached_sotd = hit
            stock_quote = hit.get("verified_quote") or _fetch_verified_stock_quote(
                hit.get("ticker") or featured_stock_raw.get("ticker")
            )
            cache_hits += 1
        else:
            uncached_sotd_raw = featured_stock_raw
            stock_quote = _fetch_verified_stock_quote(featured_stock_raw.get("ticker"))
            cache_misses += 1

    # --- 4. Fetch full text ONLY for uncached items (tiered char budgets) ---
    def _enrich_list(lst: list[dict], *, max_chars: int, skip_if_snippet_ge: int = 0) -> list[dict]:
        out = []
        for item in lst:
            snip = (item.get("snippet") or "").strip()
            if skip_if_snippet_ge and len(snip) >= skip_if_snippet_ge:
                enriched = {**item, "full_text": ""}
            else:
                full_txt, _, res_url = fetch_full_text_if_allowed(item)
                enriched = {**item, "link": res_url, "full_text": full_txt[:max_chars]}
            out.append(enriched)
            supplied_articles.append(enriched)
        return out

    enriched_econ = _enrich_list(uncached_econ_raw, max_chars=FULLTEXT_BUDGET_ECON)
    enriched_stories = _enrich_list(uncached_stories_raw, max_chars=FULLTEXT_BUDGET_STORY)
    enriched_other_movers = _enrich_list(uncached_movers_raw, max_chars=FULLTEXT_BUDGET_MOVER, skip_if_snippet_ge=140)
    enriched_sports = _enrich_list(uncached_sports_raw, max_chars=FULLTEXT_BUDGET_SHORT)
    enriched_sales = _enrich_list(uncached_sales_raw, max_chars=FULLTEXT_BUDGET_SHORT)
    enriched_misc = _enrich_list(uncached_misc_raw, max_chars=FULLTEXT_BUDGET_SHORT)

    enriched_featured_stock = None
    if isinstance(uncached_sotd_raw, dict):
        full_txt, _, res_url = fetch_full_text_if_allowed(uncached_sotd_raw)
        enriched_featured_stock = {
            **uncached_sotd_raw,
            "link": res_url,
            "full_text": full_txt[:FULLTEXT_BUDGET_ECON],
        }
        supplied_articles.append(enriched_featured_stock)

    # --- 5. Build lean `llm_input` containing ONLY uncached items (omit empty keys!) ---
    need_indexes_llm = "price_changes" in enabled_sections and has_indexes and cached_indexes_note is None
    llm_input: dict[str, Any] = {}

    if need_indexes_llm or commodities_needing_notes:
        needed_commodity_names = {c["name"] for c in commodities_needing_notes}
        llm_input["market_data"] = [
            {
                "name": m["name"], "ticker": m["ticker"], "group": m["group"],
                "open_price": m.get("open_price"), "abs_change": m.get("abs_change"),
                "change_pct": m.get("change_pct"),
            }
            for m in user_market_data
            if m.get("data_ok")
            and ((need_indexes_llm and m.get("group") == "index") or m.get("name") in needed_commodity_names)
        ]
    if need_indexes_llm:
        llm_input["indexes_articles_in_window"] = [
            {
                "title": a.get("title", ""),
                "source": _source_label(a),
                "snippet": (a.get("snippet", "") or "")[:MARKET_SNIPPET_CHARS],
            }
            for a in indexes_articles
        ]
    if commodities_needing_notes:
        llm_input["commodities_needing_notes"] = commodities_needing_notes
    if enriched_econ:
        llm_input["selected_economic_events"] = [
            _compact_article_input(e, idx=i, extra={"region": e.get("region")}, max_fulltext=FULLTEXT_BUDGET_ECON)
            for i, e in enumerate(enriched_econ, 1)
        ]
    if enriched_stories:
        llm_input["selected_stories"] = [
            _compact_article_input(s, idx=i, extra={"topic": s.get("topic"), "region": s.get("region")}, max_fulltext=FULLTEXT_BUDGET_STORY)
            for i, s in enumerate(enriched_stories, 1)
        ]
    if enriched_featured_stock:
        llm_input["featured_stock_input"] = _compact_article_input(
            enriched_featured_stock,
            extra={"ticker": enriched_featured_stock.get("ticker"), "verified_quote": stock_quote},
            max_fulltext=FULLTEXT_BUDGET_ECON,
        )
    if enriched_other_movers:
        llm_input["other_movers_input"] = [
            _compact_article_input(mv, idx=i, extra={"ticker": mv.get("ticker")}, max_fulltext=FULLTEXT_BUDGET_MOVER)
            for i, mv in enumerate(enriched_other_movers, 1)
        ]
    if enriched_sports:
        llm_input["qualifying_sports_team_news"] = [
            _compact_article_input(s, idx=i, max_fulltext=FULLTEXT_BUDGET_SHORT)
            for i, s in enumerate(enriched_sports, 1)
        ]
    if enriched_sales:
        llm_input["qualifying_team_sales"] = [
            _compact_article_input(s, idx=i, max_fulltext=FULLTEXT_BUDGET_SHORT)
            for i, s in enumerate(enriched_sales, 1)
        ]
    if uncached_recaps:
        llm_input["team_game_recaps"] = uncached_recaps
    if enriched_misc:
        llm_input["selected_misc_items"] = [
            _compact_article_input(m, idx=i, extra={"misc_category": m.get("misc_category") or "Culture"}, max_fulltext=FULLTEXT_BUDGET_SHORT)
            for i, m in enumerate(enriched_misc, 1)
        ]

    total_components = cache_hits + cache_misses
    req_model = get_digest_model()

    def _assemble_new_only(out_obj: DigestLLMOutput) -> dict[str, Any]:
        """Assemble ONLY newly synthesized items so fact-checking checks just new LLM output."""
        llm_cnotes = {c.name: c for c in out_obj.commodity_notes}
        new_cnotes = []
        for c_req in commodities_needing_notes:
            cname = c_req["name"]
            cobj = llm_cnotes.get(cname)
            note = cobj.cause_note.strip() if cobj else "No clear catalyst reported overnight."
            pot = (cobj.potential_reason or "").strip() if cobj else ""
            if "no clear catalyst" not in note.lower():
                pot = ""
            new_cnotes.append({"name": cname, "ticker": c_req.get("ticker") or "", "cause_note": note, "potential_reason": pot})

        new_econ = []
        for ev in out_obj.economic_events:
            if 1 <= ev.idx <= len(enriched_econ):
                meta = enriched_econ[ev.idx - 1]
                new_econ.append({
                    "id": meta["id"], "region": meta.get("region"), "region_tag": ev.region_tag.strip(),
                    "source_label": _source_label(meta), "link": meta.get("link", ""),
                    "event_title": ev.event_title.strip(), "summary": ev.summary.strip(),
                    "market_impact": ev.market_impact.strip(),
                })

        new_stories = []
        for st in out_obj.stories:
            if 1 <= st.idx <= len(enriched_stories):
                meta = enriched_stories[st.idx - 1]
                new_stories.append({
                    "id": meta["id"], "topic": meta.get("topic"), "region": meta.get("region"),
                    "source_label": _source_label(meta), "link": meta.get("link", ""),
                    "headline": st.headline.strip(), "summary": st.summary.strip(), "analysis": st.analysis.strip(),
                })

        new_sports = []
        for sp in out_obj.sports_team_news:
            if 1 <= sp.idx <= len(enriched_sports):
                meta = enriched_sports[sp.idx - 1]
                new_sports.append({
                    "id": meta["id"], "source_label": _source_label(meta), "link": meta.get("link", ""),
                    "headline": sp.headline.strip(), "summary": sp.summary.strip(), "analysis": sp.analysis.strip(),
                })

        new_sales = []
        for ts in out_obj.sports_team_sales:
            if 1 <= ts.idx <= len(enriched_sales):
                meta = enriched_sales[ts.idx - 1]
                new_sales.append({
                    "id": meta["id"], "source_label": _source_label(meta), "link": meta.get("link", ""),
                    "headline": ts.headline.strip(), "summary": ts.summary.strip(), "analysis": ts.analysis.strip(),
                })

        new_recaps = [
            {"team": gr.team.strip(), "recap": gr.recap.strip()}
            for gr in out_obj.game_recaps
            if gr.recap.strip()
        ] if uncached_recaps else []

        new_misc = []
        for mc in out_obj.misc_items:
            if 1 <= mc.idx <= len(enriched_misc):
                meta = enriched_misc[mc.idx - 1]
                new_misc.append({
                    "id": meta["id"],
                    "category": mc.category.strip() or meta.get("misc_category") or "Culture",
                    "source_label": _source_label(meta),
                    "link": meta.get("link", ""),
                    "headline": mc.headline.strip(),
                    "summary": mc.summary.strip(),
                    "takeaway": mc.takeaway.strip(),
                })

        new_sotd = None
        if enriched_featured_stock and out_obj.stock_of_the_day is not None:
            fs = out_obj.stock_of_the_day
            resolved_ticker = (fs.ticker or enriched_featured_stock.get("ticker") or "").strip().upper()
            new_sotd = {
                "id": enriched_featured_stock["id"], "company": fs.company.strip(), "ticker": resolved_ticker,
                "source_label": _source_label(enriched_featured_stock), "link": enriched_featured_stock.get("link", ""),
                "headline": fs.headline.strip(), "summary": fs.summary.strip(), "analysis": fs.analysis.strip(),
                "verified_quote": stock_quote,
            }

        new_movers = []
        for mv in out_obj.other_movers:
            if 1 <= mv.idx <= len(enriched_other_movers):
                meta = enriched_other_movers[mv.idx - 1]
                new_movers.append({
                    "id": meta["id"], "company": mv.company.strip(),
                    "ticker": (mv.ticker or meta.get("ticker") or "").strip().upper(),
                    "source_label": _source_label(meta), "link": meta.get("link", ""), "note": mv.note.strip(),
                })

        return {
            "indexes_cause_note": out_obj.indexes_cause_note.strip() if need_indexes_llm else "",
            "commodity_notes": new_cnotes,
            "economic_events": new_econ,
            "stories": new_stories,
            "stock_of_the_day": new_sotd,
            "other_movers": new_movers,
            "sports": {
                "team_news": new_sports,
                "team_sales": new_sales,
                "game_recaps": new_recaps,
            },
            "misc_items": new_misc,
        }

    # --- 6. Call LLM ONLY if there are cache misses ---
    needs_llm = any(
        k in llm_input
        for k in (
            "indexes_articles_in_window",
            "commodities_needing_notes",
            "selected_economic_events",
            "selected_stories",
            "featured_stock_input",
            "other_movers_input",
            "qualifying_sports_team_news",
            "qualifying_team_sales",
            "team_game_recaps",
            "selected_misc_items",
        )
    )

    new_part: dict[str, Any] = {
        "indexes_cause_note": "",
        "commodity_notes": [],
        "economic_events": [],
        "stories": [],
        "stock_of_the_day": None,
        "other_movers": [],
        "sports": {"team_news": [], "team_sales": [], "game_recaps": []},
        "misc_items": [],
    }
    fact_report: dict[str, Any] = {"passed": True, "flagged_count": 0, "flagged": [], "from_component_cache": True}
    model_used = "component-cache"

    if not needs_llm:
        print(f"  [COMPONENT CACHE] 100% cache hit ({cache_hits}/{total_components} components reused; 0 LLM tokens!)")
    else:
        print(f"  [COMPONENT CACHE] {cache_hits}/{total_components} cached; synthesizing {cache_misses} new component(s)...")
        active_client = client or LLMClient(allow_lite_fallback=allow_lite_fallback)
        sys_prompt = _build_digest_system_prompt(user)
        user_prompt = (
            "Generate the briefing JSON strictly from these inputs:\n"
            + json.dumps(llm_input, ensure_ascii=False, separators=(",", ":"))
        )
        llm_out, model_used = active_client.complete_json(
            prompt=user_prompt,
            schema=DigestLLMOutput,
            model=req_model,
            system_instruction=sys_prompt,
            temperature=0.2,
            thinking_level="LOW",
        )
        new_part = _assemble_new_only(llm_out)

        # Strict numeric fact-check on newly synthesized sections
        sections = extract_digest_text_sections(new_part)
        fact_report = check_digest(
            digest_sections=sections,
            market_data=user_market_data,
            supplied_articles=supplied_articles,
            heat_game={"recaps": uncached_recaps} if uncached_recaps else None,
            extra_numbers=[small_thresh],
            stock_quote=stock_quote,
        )

        # Surgical retry: resend ONLY the flagged section(s) + matching inputs (saves ~75-85% retry tokens!)
        if not fact_report["passed"]:
            flagged_lines = "\n".join(
                f"- ({fl['section']}) {fl['kind']} {fl['token']!r} in: ...{fl['context']}..."
                for fl in fact_report["flagged"]
            )
            flagged_names = " ".join(str(fl.get("section", "")).lower() for fl in fact_report["flagged"])
            narrow_input: dict[str, Any] = {}
            if "market_data" in llm_input and any(k in flagged_names for k in ("index", "commodity", "price", "stock")):
                narrow_input["market_data"] = llm_input["market_data"]
            section_to_input_key = [
                ("index", "indexes_articles_in_window"),
                ("commodity", "commodities_needing_notes"),
                ("econ", "selected_economic_events"),
                ("story", "selected_stories"),
                ("stock", "featured_stock_input"),
                ("mover", "other_movers_input"),
                ("sport", "qualifying_sports_team_news"),
                ("sale", "qualifying_team_sales"),
                ("recap", "team_game_recaps"),
                ("misc", "selected_misc_items"),
            ]
            for hint, inp_key in section_to_input_key:
                if hint in flagged_names and inp_key in llm_input:
                    narrow_input[inp_key] = llm_input[inp_key]
            if not narrow_input:
                narrow_input = llm_input

            print(f"  [FACT CHECK RETRY] {fact_report['flagged_count']} ungrounded figure(s); requesting surgical correction ({len(narrow_input)} section(s))...")
            fix_prompt = (
                "Fix ONLY the ungrounded number(s) flagged below (remove or replace ONLY with exact figures from the inputs; keep all other items identical):\n"
                f"{flagged_lines}\n\n"
                "Draft JSON:\n" + llm_out.model_dump_json(exclude_defaults=True)
                + "\n\nRelevant source inputs:\n" + json.dumps(narrow_input, ensure_ascii=False, separators=(",", ":"))
            )
            llm_out, model_used = active_client.complete_json(
                prompt=fix_prompt,
                schema=DigestLLMOutput,
                model=model_used,
                system_instruction=sys_prompt,
                temperature=0.1,
                thinking_level="LOW",
            )
            new_part = _assemble_new_only(llm_out)
            sections = extract_digest_text_sections(new_part)
            fact_report = check_digest(
                digest_sections=sections,
                market_data=user_market_data,
                supplied_articles=supplied_articles,
                heat_game={"recaps": uncached_recaps} if uncached_recaps else None,
                extra_numbers=[small_thresh],
                stock_quote=stock_quote,
            )

        # Persist newly fact-checked components into shared `daily_story_cards` for all other subscribers!
        if fact_report.get("passed") and use_component_cache:
            cards_to_save: list[tuple[str, str, dict[str, Any]]] = []
            if need_indexes_llm and new_part.get("indexes_cause_note"):
                cards_to_save.append(("indexes", indexes_cache_key, {"indexes_cause_note": new_part["indexes_cause_note"]}))
            for cn in new_part.get("commodity_notes") or []:
                cards_to_save.append((
                    "commodity",
                    f"{cn['name'].lower()}:{market_slot}",
                    {"cause_note": cn["cause_note"], "potential_reason": cn.get("potential_reason", "")},
                ))
            for ev in new_part.get("economic_events") or []:
                if ev.get("id"):
                    cards_to_save.append(("econ", str(ev["id"]), ev))
            for st in new_part.get("stories") or []:
                if st.get("id"):
                    cards_to_save.append(("story", str(st["id"]), st))
            if isinstance(new_part.get("stock_of_the_day"), dict) and new_part["stock_of_the_day"].get("id"):
                cards_to_save.append(("sotd", str(new_part["stock_of_the_day"]["id"]), new_part["stock_of_the_day"]))
            for mv in new_part.get("other_movers") or []:
                if mv.get("id"):
                    cards_to_save.append(("mover", str(mv["id"]), mv))
            for sp in (new_part.get("sports") or {}).get("team_news") or []:
                if sp.get("id"):
                    cards_to_save.append(("sports", str(sp["id"]), sp))
            for ts in (new_part.get("sports") or {}).get("team_sales") or []:
                if ts.get("id"):
                    cards_to_save.append(("sales", str(ts["id"]), ts))
            for gr in (new_part.get("sports") or {}).get("game_recaps") or []:
                tkey = str(gr.get("team") or "").strip().lower()
                if tkey:
                    cards_to_save.append(("recap", tkey, gr))
            for mc in new_part.get("misc_items") or []:
                if mc.get("id"):
                    cards_to_save.append(("misc", str(mc["id"]), mc))

            if cards_to_save:
                try:
                    from db_store import save_story_cards_db

                    save_story_cards_db(ed_date, cards_to_save, model_used=model_used)
                except Exception:
                    pass

    # --- 7. Merge cached + newly synthesized components in exact original user-ranked order ---
    new_cnotes_by_name = {c["name"]: c for c in (new_part.get("commodity_notes") or [])}
    ordered_cnotes = []
    if "price_changes" in enabled_sections:
        for m in user_market_data:
            if m.get("group") != "commodity":
                continue
            cname = m["name"]
            if cname in deterministic_commodity_notes:
                note = deterministic_commodity_notes[cname]
                pot = ""
            elif cname in cached_commodity_notes:
                note = cached_commodity_notes[cname]["cause_note"]
                pot = cached_commodity_notes[cname].get("potential_reason", "")
            elif cname in new_cnotes_by_name:
                note = new_cnotes_by_name[cname]["cause_note"]
                pot = new_cnotes_by_name[cname].get("potential_reason", "")
            else:
                note = "No clear catalyst reported overnight."
                pot = ""
            ordered_cnotes.append({"name": cname, "ticker": m["ticker"], "cause_note": note, "potential_reason": pot})

    def _merge_ordered(orig_list: list[dict[str, Any]], cached_map: dict[str, dict[str, Any]], new_list: list[dict[str, Any]]) -> list[dict[str, Any]]:
        new_by_id = {str(x.get("id") or ""): x for x in new_list if x.get("id")}
        merged = []
        for orig in orig_list:
            oid = str(orig.get("id") or "")
            if oid in cached_map:
                merged.append(cached_map[oid])
            elif oid in new_by_id:
                merged.append(new_by_id[oid])
        return merged

    final_econ = _merge_ordered(selected_econ, cached_econ_map, new_part.get("economic_events") or [])
    final_stories = _merge_ordered(selected_stories, cached_story_map, new_part.get("stories") or [])
    final_movers = _merge_ordered(other_movers_raw, cached_mover_map, new_part.get("other_movers") or [])
    final_sports = _merge_ordered(qual_sports, cached_sports_map, (new_part.get("sports") or {}).get("team_news") or [])
    final_sales = _merge_ordered(qual_sales, cached_sales_map, (new_part.get("sports") or {}).get("team_sales") or [])
    final_misc = _merge_ordered(qual_misc, cached_misc_map, new_part.get("misc_items") or [])

    new_recaps_by_team = {
        str(gr.get("team") or "").strip().lower(): gr
        for gr in ((new_part.get("sports") or {}).get("game_recaps") or [])
    }
    final_recaps = []
    for rc in user_recaps:
        tkey = str(rc.get("team") or "").strip().lower()
        if tkey in cached_recap_map:
            final_recaps.append(cached_recap_map[tkey])
        elif tkey in new_recaps_by_team:
            final_recaps.append(new_recaps_by_team[tkey])

    final_stock_of_day = cached_sotd or new_part.get("stock_of_the_day")
    if isinstance(final_stock_of_day, dict):
        final_stock_of_day = dict(final_stock_of_day)
        resolved_tkr = (final_stock_of_day.get("ticker") or (featured_stock_raw or {}).get("ticker") or "").strip().upper()
        chart_path = generate_stock_chart(resolved_tkr) if resolved_tkr else None
        final_stock_of_day["chart_file"] = chart_path.name if chart_path else None
        if stock_quote and not final_stock_of_day.get("verified_quote"):
            final_stock_of_day["verified_quote"] = stock_quote

    final_indexes_note = ""
    if "price_changes" in enabled_sections and has_indexes:
        final_indexes_note = (
            cached_indexes_note
            if cached_indexes_note is not None
            else (new_part.get("indexes_cause_note") or "")
        )

    digest_obj = {
        "indexes_cause_note": final_indexes_note,
        "commodity_notes": ordered_cnotes,
        "economic_events": final_econ,
        "stories": final_stories,
        "stock_of_the_day": final_stock_of_day,
        "other_movers": final_movers,
        "sports": {
            "team_news": final_sports,
            "team_sales": final_sales,
            "game_recaps": final_recaps,
        },
        "misc_items": final_misc,
    }

    payload = {
        "generated_at_et": datetime.now(NY_TZ).isoformat(),
        "user": {
            "id": user.user_id,
            "name": user.name,
            "email": user.email,
            "timezone": user.timezone,
            "newsletter_title": user.newsletter_title,
            "manage_token": user.manage_token,
            "enabled_sections": user.enabled_sections,
        },
        "model_requested": req_model,
        "model_used": model_used,
        "word_count": _word_count(digest_obj),
        "fact_check": fact_report,
        "digest": digest_obj,
        "market_data": user_market_data,
        "stock_quote": stock_quote,
        "supplied_articles": supplied_articles,
        "extra_allowed_numbers": [small_thresh],
        "component_cache_stats": {"hits": cache_hits, "misses": cache_misses},
    }
    return payload, fact_report, model_used


def main() -> None:
    parser = argparse.ArgumentParser(description="Stage 4 digest generation")
    parser.add_argument("--profile", type=str, default=str(PROJECT_ROOT / "config" / "profile.json"))
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--allow-lite-fallback", action="store_true", default=True)
    parser.add_argument("--no-lite-fallback", dest="allow_lite_fallback", action="store_false")
    args = parser.parse_args()

    user = load_user(args.profile)
    market_data = json.loads(MARKET_PATH.read_text(encoding="utf-8")) if MARKET_PATH.is_file() else []
    items = json.loads(ITEMS_PATH.read_text(encoding="utf-8")) if ITEMS_PATH.is_file() else []
    items_by_id = {i["id"]: i for i in items}
    matches = json.loads(MATCHES_PATH.read_text(encoding="utf-8")) if MATCHES_PATH.is_file() else {}
    selection = json.loads(SELECTION_PATH.read_text(encoding="utf-8")).get("selection", {}) if SELECTION_PATH.is_file() else {}
    recaps = json.loads(RECAPS_PATH.read_text(encoding="utf-8")) if RECAPS_PATH.is_file() else {}

    payload, fact_report, model_used = generate_for_user(
        user, market_data, items_by_id, matches, selection, recaps,
        allow_lite_fallback=args.allow_lite_fallback,
    )
    DIGEST_JSON_PATH.parent.mkdir(parents=True, exist_ok=True)
    DIGEST_JSON_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    now_ny = datetime.now(NY_TZ)
    html = render_digest_html(
        digest=payload["digest"],
        market_data=payload["market_data"],
        date_label=now_ny.strftime("%A, %B %d, %Y"),
        user_name=user.name,
        newsletter_title=user.newsletter_title,
        target_read_minutes=user.target_read_minutes,
        enabled_sections=user.enabled_sections,
        embed_mode="data_uri",
    )
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    out_html = OUTPUT_DIR / f"digest_{now_ny.strftime('%Y-%m-%d')}.html"
    out_html.write_text(html, encoding="utf-8")
    print(f"Model: {model_used} | Words: {payload['word_count']} | Fact-check passed: {fact_report['passed']} | HTML: {out_html}")


if __name__ == "__main__":
    main()
