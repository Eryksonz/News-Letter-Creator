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
MAX_FULLTEXT_CHARS = 3500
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
    return f"""You are writing a personalized daily briefing focused on: {topic_list}.
Target length: substantive, high-signal {user.target_read_minutes}-minute read. Every sentence must earn its place.

WRITING STYLE (FT news precision + Axios Pro Rata punchiness — NO AI SLOP):
- Lead immediately with the concrete fact, actor, and supplied number. Use plain, active verbs.
- Keep sentences short and readable. No corporate jargon or throat-clearing.
- In `analysis` and `market_impact`, explain the real mechanism or direct second-order consequence. NEVER repeat the summary in fluffier words.
- STRICTLY BANNED PHRASES & AI CLICHÉS:
  "underscores", "highlights the intersection", "creates a complex backdrop", "broader macroeconomic pressures",
  "marks a critical threshold", "represents a notable", "signal strategic shifts", "will be closely watched",
  "investors should monitor", "observers will be watching", "analysts will monitor", "stakeholders must track",
  "market participants should watch", "crucial for", "pivotal", "delve", "landscape", "navigating", "robust",
  "tapestry", "heightened volatility", "in the near term", "remains to be seen".

STRICT GROUNDING & FACT RULES (CRITICAL — VIOLATIONS FAIL THE PIPELINE):
1. You may ONLY state numbers, prices, dollar amounts, and percentages that appear EXPLICITLY in the supplied JSON inputs.
2. NEVER invent, estimate, extrapolate, or pull ANY price, percentage, index level, or dollar figure from memory. If a number is not in the supplied inputs, DO NOT WRITE IT.
3. For `indexes_cause_note`: write 1–2 crisp sentences covering the tracked equity indexes based ONLY on `indexes_articles_in_window` (or "No clear catalyst reported overnight.", or "" if no indexes are in `market_data`).
4. For each asset in `commodities_needing_notes`:
   - If its `articles_in_window` clearly explain the move: write 1–2 crisp sentences in `cause_note` and leave `potential_reason` as "".
   - Otherwise: set `cause_note` to EXACTLY "No clear catalyst reported overnight." AND set `potential_reason` to 1–2 crisp sentences grounded ONLY in broader supplied overnight market context with ZERO invented numbers.
5. For `economic_events`, `stories`, `stock_of_the_day`, `other_movers`, `sports_team_news`, `sports_team_sales`, `game_recaps`, and `misc_items`: follow each schema field strictly and return empty lists / null when the corresponding input list is empty."""


def _source_label(item: dict[str, Any]) -> str:
    src = item.get("source") or {}
    return src.get("publisher") or src.get("feed") or "Source"


def _word_count(digest: dict[str, Any]) -> int:
    sections = extract_digest_text_sections(digest)
    return sum(len(txt.split()) for _, txt in sections)


def generate_for_user(
    user: UserProfile,
    all_market_data: list[dict[str, Any]],
    items_by_id: dict[str, dict[str, Any]],
    article_matches: dict[str, list[str]],
    selection: dict[str, Any],
    all_sports_recaps: dict[str, dict[str, Any]] | None = None,
    allow_lite_fallback: bool = True,
) -> tuple[dict[str, Any], dict[str, Any], str]:
    enabled_sections = set(user.enabled_sections)
    user_market_data = _filter_market_data_for_user(user, all_market_data)
    small_thresh = user.small_move_threshold_pct

    # Gather index articles
    index_article_ids: list[str] = []
    seen_idx: set[str] = set()
    has_indexes = any(m.get("group") == "index" for m in user_market_data)
    if "price_changes" in enabled_sections and has_indexes:
        for m in user_market_data:
            if m.get("group") == "index":
                for aid in article_matches.get(m["name"], []):
                    if aid not in seen_idx and aid in items_by_id:
                        seen_idx.add(aid)
                        index_article_ids.append(aid)
    indexes_articles = [items_by_id[aid] for aid in index_article_ids[:10]]

    # Pre-resolve deterministic commodity rules
    deterministic_commodity_notes: dict[str, str] = {}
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
            aids = [aid for aid in article_matches.get(cname, []) if aid in items_by_id]
            arts = [items_by_id[aid] for aid in aids[:10]]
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
                        "published": a.get("published", ""),
                        "snippet": (a.get("snippet", "") or "")[:500],
                    }
                    for a in arts
                ],
            })

    selected_econ = list(selection.get("economic_events", []))[: user.max_economic_events] if "economic_events" in enabled_sections else []
    selected_stories = list(selection.get("main_stories", []))[: user.max_stories] if "stories" in enabled_sections else []
    featured_stock_raw = selection.get("stock_of_the_day") if "stock_of_the_day" in enabled_sections else None
    other_movers_raw = list(selection.get("other_movers", []))[: user.other_movers_max] if "stock_of_the_day" in enabled_sections else []
    qual_sports = list(selection.get("sports_team_news") or selection.get("sports_texans_astros") or []) if "sports" in enabled_sections else []
    qual_sales = list(selection.get("sports_team_sales", [])) if "sports" in enabled_sections else []
    qual_misc = list(selection.get("misc_items", [])) if "misc" in enabled_sections else []
    user_recaps = _filter_recaps_for_user(user, all_sports_recaps or {}) if "sports" in enabled_sections else []

    def _enrich_list(lst: list[dict]) -> list[dict]:
        out = []
        for item in lst:
            full_txt, status, res_url = fetch_full_text_if_allowed(item)
            enriched = {**item, "link": res_url, "full_text": full_txt}
            out.append(enriched)
            supplied_articles.append(enriched)
        return out

    enriched_econ = _enrich_list(selected_econ)
    enriched_stories = _enrich_list(selected_stories)
    enriched_other_movers = _enrich_list(other_movers_raw)
    enriched_sports = _enrich_list(qual_sports)
    enriched_sales = _enrich_list(qual_sales)
    enriched_misc = _enrich_list(qual_misc)

    enriched_featured_stock = None
    stock_quote = None
    if isinstance(featured_stock_raw, dict):
        full_txt, _, res_url = fetch_full_text_if_allowed(featured_stock_raw)
        enriched_featured_stock = {**featured_stock_raw, "link": res_url, "full_text": full_txt}
        supplied_articles.append(enriched_featured_stock)
        stock_quote = _fetch_verified_stock_quote(featured_stock_raw.get("ticker"))

    llm_input = {
        "market_data": [
            {
                "name": m["name"], "ticker": m["ticker"], "group": m["group"],
                "open_price": m.get("open_price"), "abs_change": m.get("abs_change"),
                "change_pct": m.get("change_pct"), "data_ok": m.get("data_ok"),
            }
            for m in user_market_data
        ],
        "indexes_articles_in_window": [
            {"title": a.get("title", ""), "source": _source_label(a), "published": a.get("published", ""), "snippet": (a.get("snippet", "") or "")[:500]}
            for a in indexes_articles
        ],
        "commodities_needing_notes": commodities_needing_notes,
        "selected_economic_events": [
            {"idx": i, "region": e.get("region"), "source": _source_label(e), "published": e.get("published"), "title": e.get("title"), "snippet": e.get("snippet", ""), "full_text": e.get("full_text", "")}
            for i, e in enumerate(enriched_econ, 1)
        ],
        "selected_stories": [
            {"idx": i, "topic": s.get("topic"), "region": s.get("region"), "source": _source_label(s), "published": s.get("published"), "title": s.get("title"), "snippet": s.get("snippet", ""), "full_text": s.get("full_text", "")}
            for i, s in enumerate(enriched_stories, 1)
        ],
        "featured_stock_input": (
            {
                "ticker": enriched_featured_stock.get("ticker"),
                "source": _source_label(enriched_featured_stock),
                "published": enriched_featured_stock.get("published"),
                "title": enriched_featured_stock.get("title"),
                "snippet": enriched_featured_stock.get("snippet", ""),
                "full_text": enriched_featured_stock.get("full_text", ""),
                "verified_quote": stock_quote,
            }
            if enriched_featured_stock
            else None
        ),
        "other_movers_input": [
            {"idx": i, "ticker": mv.get("ticker"), "source": _source_label(mv), "title": mv.get("title"), "snippet": mv.get("snippet", ""), "full_text": mv.get("full_text", "")}
            for i, mv in enumerate(enriched_other_movers, 1)
        ],
        "qualifying_sports_team_news": [
            {"idx": i, "source": _source_label(s), "title": s.get("title"), "snippet": s.get("snippet", ""), "full_text": s.get("full_text", "")}
            for i, s in enumerate(enriched_sports, 1)
        ],
        "qualifying_team_sales": [
            {"idx": i, "source": _source_label(s), "title": s.get("title"), "snippet": s.get("snippet", ""), "full_text": s.get("full_text", "")}
            for i, s in enumerate(enriched_sales, 1)
        ],
        "team_game_recaps": user_recaps,
        "selected_misc_items": [
            {"idx": i, "misc_category": m.get("misc_category") or "Culture", "source": _source_label(m), "title": m.get("title"), "snippet": m.get("snippet", ""), "full_text": m.get("full_text", "")}
            for i, m in enumerate(enriched_misc, 1)
        ],
    }

    req_model = get_digest_model()
    client = LLMClient(allow_lite_fallback=allow_lite_fallback)
    sys_prompt = _build_digest_system_prompt(user)
    user_prompt = (
        "Generate the structured daily briefing JSON strictly from the inputs below:\n\n"
        + json.dumps(llm_input, ensure_ascii=False, indent=2)
    )
    llm_out, model_used = client.complete_json(
        prompt=user_prompt,
        schema=DigestLLMOutput,
        model=req_model,
        system_instruction=sys_prompt,
        temperature=0.2,
        thinking_level="LOW",
    )

    chart_path = None
    if enriched_featured_stock and llm_out.stock_of_the_day is not None:
        resolved_tkr_init = (llm_out.stock_of_the_day.ticker or enriched_featured_stock.get("ticker") or "").strip().upper()
        chart_path = generate_stock_chart(resolved_tkr_init) if resolved_tkr_init else None

    def _assemble_digest(out_obj: DigestLLMOutput) -> dict[str, Any]:
        llm_cnotes = {c.name: c for c in out_obj.commodity_notes}
        ordered_cnotes = []
        if "price_changes" in enabled_sections:
            for m in user_market_data:
                if m.get("group") != "commodity":
                    continue
                cname = m["name"]
                if cname in deterministic_commodity_notes:
                    note = deterministic_commodity_notes[cname]
                    pot = ""
                else:
                    cobj = llm_cnotes.get(cname)
                    note = cobj.cause_note.strip() if cobj else "No clear catalyst reported overnight."
                    pot = (cobj.potential_reason or "").strip() if cobj else ""
                    if "no clear catalyst" not in note.lower():
                        pot = ""
                ordered_cnotes.append({"name": cname, "ticker": m["ticker"], "cause_note": note, "potential_reason": pot})

        final_econ = []
        for ev in out_obj.economic_events:
            if 1 <= ev.idx <= len(enriched_econ):
                meta = enriched_econ[ev.idx - 1]
                final_econ.append({
                    "id": meta["id"], "region": meta.get("region"), "region_tag": ev.region_tag.strip(),
                    "source_label": _source_label(meta), "link": meta.get("link", ""),
                    "event_title": ev.event_title.strip(), "summary": ev.summary.strip(),
                    "market_impact": ev.market_impact.strip(),
                })

        final_stories = []
        for st in out_obj.stories:
            if 1 <= st.idx <= len(enriched_stories):
                meta = enriched_stories[st.idx - 1]
                final_stories.append({
                    "id": meta["id"], "topic": meta.get("topic"), "region": meta.get("region"),
                    "source_label": _source_label(meta), "link": meta.get("link", ""),
                    "headline": st.headline.strip(), "summary": st.summary.strip(), "analysis": st.analysis.strip(),
                })

        final_sports = []
        for sp in out_obj.sports_team_news:
            if 1 <= sp.idx <= len(enriched_sports):
                meta = enriched_sports[sp.idx - 1]
                final_sports.append({
                    "id": meta["id"], "source_label": _source_label(meta), "link": meta.get("link", ""),
                    "headline": sp.headline.strip(), "summary": sp.summary.strip(), "analysis": sp.analysis.strip(),
                })

        final_sales = []
        for ts in out_obj.sports_team_sales:
            if 1 <= ts.idx <= len(enriched_sales):
                meta = enriched_sales[ts.idx - 1]
                final_sales.append({
                    "id": meta["id"], "source_label": _source_label(meta), "link": meta.get("link", ""),
                    "headline": ts.headline.strip(), "summary": ts.summary.strip(), "analysis": ts.analysis.strip(),
                })

        final_recaps = [
            {"team": gr.team.strip(), "recap": gr.recap.strip()}
            for gr in out_obj.game_recaps
            if gr.recap.strip()
        ] if user_recaps else []

        final_misc = []
        for mc in out_obj.misc_items:
            if 1 <= mc.idx <= len(enriched_misc):
                meta = enriched_misc[mc.idx - 1]
                final_misc.append({
                    "id": meta["id"],
                    "category": mc.category.strip() or meta.get("misc_category") or "Culture",
                    "source_label": _source_label(meta),
                    "link": meta.get("link", ""),
                    "headline": mc.headline.strip(),
                    "summary": mc.summary.strip(),
                    "takeaway": mc.takeaway.strip(),
                })

        final_stock_of_day = None
        if enriched_featured_stock and out_obj.stock_of_the_day is not None:
            fs = out_obj.stock_of_the_day
            resolved_ticker = (fs.ticker or enriched_featured_stock.get("ticker") or "").strip().upper()
            final_stock_of_day = {
                "id": enriched_featured_stock["id"], "company": fs.company.strip(), "ticker": resolved_ticker,
                "source_label": _source_label(enriched_featured_stock), "link": enriched_featured_stock.get("link", ""),
                "headline": fs.headline.strip(), "summary": fs.summary.strip(), "analysis": fs.analysis.strip(),
                "verified_quote": stock_quote, "chart_file": chart_path.name if chart_path else None,
            }

        final_other_movers = []
        for mv in out_obj.other_movers:
            if 1 <= mv.idx <= len(enriched_other_movers):
                meta = enriched_other_movers[mv.idx - 1]
                final_other_movers.append({
                    "id": meta["id"], "company": mv.company.strip(),
                    "ticker": (mv.ticker or meta.get("ticker") or "").strip().upper(),
                    "source_label": _source_label(meta), "link": meta.get("link", ""), "note": mv.note.strip(),
                })

        return {
            "indexes_cause_note": out_obj.indexes_cause_note.strip() if ("price_changes" in enabled_sections and has_indexes) else "",
            "commodity_notes": ordered_cnotes,
            "economic_events": final_econ,
            "stories": final_stories,
            "stock_of_the_day": final_stock_of_day,
            "other_movers": final_other_movers,
            "sports": {
                "team_news": final_sports,
                "team_sales": final_sales,
                "game_recaps": final_recaps,
            },
            "misc_items": final_misc,
        }

    digest_obj = _assemble_digest(llm_out)

    # Strict numeric fact check with 1 automatic self-correction retry
    sections = extract_digest_text_sections(digest_obj)
    fact_report = check_digest(
        digest_sections=sections,
        market_data=user_market_data,
        supplied_articles=supplied_articles,
        heat_game={"recaps": user_recaps} if user_recaps else None,
        extra_numbers=[small_thresh],
        stock_quote=stock_quote,
    )
    if not fact_report["passed"]:
        flagged_lines = "\n".join(
            f"- ({fl['section']}) {fl['kind']} {fl['token']!r} in: ...{fl['context']}..."
            for fl in fact_report["flagged"]
        )
        print(f"  [FACT CHECK RETRY] {fact_report['flagged_count']} ungrounded figure(s); requesting correction...")
        fix_prompt = (
            "Your previous JSON draft failed our strict numeric fact-checker because the following "
            "number(s) did not appear verbatim in the supplied inputs:\n"
            f"{flagged_lines}\n\n"
            "Return the FULL corrected JSON matching the exact same schema. Remove or rephrase any "
            "ungrounded figure (or replace ONLY with an exact figure from the original inputs).\n\n"
            "Previous draft JSON:\n" + llm_out.model_dump_json(indent=2)
            + "\n\nOriginal supplied inputs:\n" + json.dumps(llm_input, ensure_ascii=False, indent=2)
        )
        llm_out, model_used = client.complete_json(
            prompt=fix_prompt,
            schema=DigestLLMOutput,
            model=model_used,
            system_instruction=sys_prompt,
            temperature=0.1,
            thinking_level="LOW",
        )
        digest_obj = _assemble_digest(llm_out)
        sections = extract_digest_text_sections(digest_obj)
        fact_report = check_digest(
            digest_sections=sections,
            market_data=user_market_data,
            supplied_articles=supplied_articles,
            heat_game={"recaps": user_recaps} if user_recaps else None,
            extra_numbers=[small_thresh],
            stock_quote=stock_quote,
        )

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
