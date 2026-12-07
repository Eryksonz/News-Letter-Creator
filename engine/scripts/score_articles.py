"""Stage 3 – Dynamic multi-user LLM scoring & profile-driven article selection.

Generalized from newsletterv1 so ANY subscriber's custom topics, topic weights,
domestic/global balance, sports teams, and misc/culture beats are scored dynamically.
"""

from __future__ import annotations

import argparse
import difflib
import json
import math
import re
import sys
import time
from collections import Counter
from pathlib import Path
from typing import List, Literal, Optional

from pydantic import BaseModel, Field

PROJECT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))

from llm import LLMClient, get_digest_model, get_provider, get_scoring_model
from story_history import (
    content_tokens,
    entity_tokens,
    format_history_for_prompt,
    is_duplicate_of_history,
    load_recent_history,
)
from user_profile import DEFAULT_PROFILE_PATH, UserProfile, load_user

ITEMS_PATH = PROJECT_ROOT / "data" / "fetched_items.json"
OUT_PATH = PROJECT_ROOT / "data" / "scored_selection.json"


# ---------------------------------------------------------------------------
# Structured JSON schema (dynamic topic string for arbitrary subscriber beats)
# ---------------------------------------------------------------------------

class ScoredItem(BaseModel):
    idx: int = Field(ge=1, description="1-based idx from batch")
    topic: str = Field(
        description="Exact topic from ALLOWED TOPICS, or 'Economic_Event'|'Stock_Mover'|'Sports_Team_News'|'Sports_Team_Sales'|'Misc_Interest'|'Ignore'"
    )
    region: Literal["us", "global"]
    score: int = Field(ge=0, le=10, description="0-10 materiality (0 for Ignore)")
    ticker: Optional[str] = Field(
        default=None,
        description="Stock ticker ONLY if topic=='Stock_Mover', else null",
    )
    preferred_sector: bool = Field(
        default=False,
        description="True ONLY if Stock_Mover in preferred sector",
    )
    misc_category: Optional[str] = Field(
        default=None,
        description="Exact misc beat name ONLY if topic=='Misc_Interest', else null",
    )
    reason: str = Field(default="", description="Empty '' if score<6; else 2-4 words")


class ScoringBatchResponse(BaseModel):
    items: List[ScoredItem]


# ---------------------------------------------------------------------------
# Prompt builder
# ---------------------------------------------------------------------------

def _build_system_prompt(user: UserProfile, recent_history: list[dict] | None = None) -> str:
    topic_names = [t["name"] for t in user.topics]
    topics_desc = "\n".join(
        f"- \"{t['name']}\" (weight {int(round(t['weight'] * 100))}%): "
        + ("; ".join(t.get("focus") or []) or f"Major news, deals, and developments in {t['name']}")
        for t in user.topics
    )
    ignore_desc = "\n".join(f"- {x}" for x in user.ignore) or "- celebrity gossip, unsourced rumors, clickbait"
    exceptions_desc = "\n".join(f"- {x}" for x in user.allow_exceptions) or "- Data-grounded analysis within the user's topics"

    econ_cfg = user.economic_events
    econ_prio = "\n".join(
        f"  - {x}"
        for x in (
            econ_cfg.get("priority")
            or [
                "United States (primary): Fed meetings/decisions/minutes, CPI/PCE inflation, jobs/unemployment, GDP, retail sales, ISM/PMI",
                "European Union / ECB / global central banks: rate decisions, inflation, major tariffs or sanctions",
            ]
        )
    )
    econ_exc = "; ".join(econ_cfg.get("exclude") or ["minor regional surveys", "routine commentary with no data release"])
    econ_min = user.economic_events_min_score

    sotd_cfg = user.stock_of_the_day
    sotd_pref = ", ".join(sotd_cfg.get("sector_preference") or topic_names[:2] or ["Markets"])
    sotd_min = user.stock_of_the_day_min_score

    sports_teams = user.sports_teams
    sports_block = ""
    if sports_teams or user.include_team_sales:
        teams_str = ", ".join(sports_teams) if sports_teams else "(none)"
        sports_block = (
            f"\nSPORTS RULES:\n"
            f"- Followed teams: {teams_str}\n"
            f"- For major moves involving the followed teams (topic=\"Sports_Team_News\"): score {user.sports_min_score}-10 ONLY for significant player signings/extensions/trades or head coach/manager/front-office changes. Score 0 for routine game previews, practice squad, waiver churn, or minor injuries.\n"
        )
        if user.include_team_sales:
            sports_block += "- Sports team sales & ownership deals (topic=\"Sports_Team_Sales\"): score 1-10 based on materiality.\n"
        sports_block += "- All other sports -> topic=\"Ignore\", score=0.\n"
    else:
        sports_block = "\nSPORTS RULES:\n- User did not opt into sports -> assign all sports articles topic=\"Ignore\", score=0.\n"

    misc_block = ""
    if user.misc_topics:
        misc_lines = "\n".join(
            f"  - \"{m['name']}\"" + (f": {'; '.join(m['focus'])}" if m.get("focus") else "")
            for m in user.misc_topics
        )
        misc_block = (
            "\nMISC / CULTURE INTERESTS (topic=\"Misc_Interest\"):\n"
            "Use topic=\"Misc_Interest\" (and set `misc_category` to the exact interest name) ONLY for notable releases, awards, tours, box office, or industry moves in:\n"
            f"{misc_lines}\n"
            "- Score 7-10 for major releases/events; score 0 for trivial gossip.\n"
        )

    history_block = format_history_for_prompt(recent_history or [])
    history_section = ""
    if history_block:
        history_section = (
            "\n\nRECENTLY COVERED IN PRIOR ISSUES — DO NOT REPEAT:\n"
            f"{history_block}\n"
            "STRICT NON-REPETITION RULE: If an article covers the SAME underlying event, deal, earnings report, "
            "or announcement listed above with NO major new development, assign topic=\"Ignore\" and score=0."
        )

    allowed_list = ", ".join([f'"{n}"' for n in topic_names] + [
        '"Economic_Event"', '"Stock_Mover"', '"Sports_Team_News"', '"Sports_Team_Sales"', '"Misc_Interest"', '"Ignore"'
    ])

    return f"""Score candidate news items for a daily briefing.

ALLOWED `topic`: {allowed_list}

TOPICS:
{topics_desc}

Economic_Event: concrete macro data, central bank decisions, or major tariffs/sanctions. Priority (score {econ_min}-10):
{econ_prio}
Exclude (<=4 or Ignore): {econ_exc}.

Stock_Mover: single public company moving sharply on earnings, guidance, M&A, buyback, ruling, or major launch (score {sotd_min}-10). Set `ticker` if known, `preferred_sector=true` if in {sotd_pref}. No index wraps or private-only firms.

RULES: 7-10 = concrete deals, earnings, official/policy actions, macro prints, driver-backed price moves. 4-6 = secondary. 0/Ignore = off-topic, rumors, fluff, or ignore list:
{ignore_desc}
Exceptions: {exceptions_desc}{sports_block}{misc_block}
Tiers: 1=primary/official (prefer on ties), 2=trade/vetted, 3=aggregator.{history_section}

Score EVERY item (`idx`, `topic`, `region`, `score`, plus `ticker`/`preferred_sector`/`misc_category` only when applicable). Leave `reason` empty "" when score<6; otherwise max 4 words."""


def _slim_item(idx: int, item: dict) -> dict:
    src = item.get("source") or {}
    source_name = (src.get("publisher") or src.get("feed") or "").strip()
    out: dict = {
        "i": idx,
        "t": (item.get("title") or "").strip(),
        "tier": int(item.get("tier") or 3),
    }
    if source_name:
        out["src"] = source_name
    cat = (item.get("category") or "").strip()
    if cat:
        out["cat"] = cat
    snip = (item.get("snippet") or "").strip()
    if snip:
        out["s"] = snip[:180]
    return out


def _is_near_duplicate_story(cand: dict, existing_list: list[dict]) -> bool:
    c_link = (cand.get("link") or "").split("?")[0].rstrip("/")
    c_title_raw = (cand.get("title") or "").strip()
    c_title = c_title_raw.lower()
    c_toks = content_tokens(c_title_raw)
    c_ents = entity_tokens(c_title_raw)
    c_snip_toks = content_tokens(f"{c_title_raw} {cand.get('snippet', '')}")
    c_feed = (cand.get("source") or {}).get("feed", "")
    c_topic = cand.get("topic", "")
    for ex in existing_list:
        e_link = (ex.get("link") or "").split("?")[0].rstrip("/")
        if c_link and c_link == e_link:
            return True
        e_title_raw = (ex.get("title") or "").strip()
        e_title = e_title_raw.lower()
        if difflib.SequenceMatcher(None, c_title, e_title).ratio() >= 0.62:
            return True
        e_toks = content_tokens(e_title_raw)
        if c_toks and e_toks:
            shared = c_toks & e_toks
            overlap = len(shared) / min(len(c_toks), len(e_toks))
            if overlap >= 0.45 and len(shared) >= 2:
                return True
            e_feed = (ex.get("source") or {}).get("feed", "")
            if c_feed and c_feed == e_feed and len(shared) >= 2 and (overlap >= 0.35 or c_title[:12] == e_title[:12]):
                return True
            e_ents = entity_tokens(e_title_raw)
            if c_topic and c_topic == ex.get("topic") and len(c_ents & e_ents) >= 2:
                return True
        e_snip_toks = content_tokens(f"{e_title_raw} {ex.get('snippet', '')}")
        if c_snip_toks and e_snip_toks:
            s_shared = c_snip_toks & e_snip_toks
            s_overlap = len(s_shared) / min(len(c_snip_toks), len(e_snip_toks))
            if s_overlap >= 0.50 and len(s_shared) >= 5:
                return True
    return False


def _normalize_topic(raw_topic: str, main_topics_map: dict[str, str]) -> str:
    t = (raw_topic or "").strip()
    special = {
        "economic_event": "Economic_Event",
        "stock_mover": "Stock_Mover",
        "sports_team_news": "Sports_Team_News",
        "sports_texans_astros": "Sports_Team_News",
        "sports_team_sales": "Sports_Team_Sales",
        "misc_interest": "Misc_Interest",
        "ignore": "Ignore",
    }
    if t.lower() in special:
        return special[t.lower()]
    if t.lower() in main_topics_map:
        return main_topics_map[t.lower()]
    return "Ignore"


def select_articles(scored_records: list[dict], user: UserProfile) -> dict:
    """Apply user's topic weights, geography split, story cap, economic events, stocks, sports, and misc rules."""
    max_stories = user.max_stories
    topic_weights = {t["name"]: float(t["weight"]) for t in user.topics}
    geo_cfg = user.geography or {"us": 0.7, "global": 0.3}
    global_ratio = float(geo_cfg.get("global", 0.3))
    min_global = round(max_stories * global_ratio) if global_ratio > 0.05 else 0

    econ_max = user.max_economic_events
    econ_min = user.economic_events_min_score
    sotd_min = user.stock_of_the_day_min_score
    other_movers_max = user.other_movers_max
    enabled_sections = set(user.enabled_sections)

    # 1. Economic Events
    selected_econ: list[dict] = []
    econ_ids: set[str] = set()
    if "economic_events" in enabled_sections:
        econ_pool = [
            r for r in scored_records
            if r["topic"] == "Economic_Event" and r["score"] >= econ_min
        ]
        prefer_us = float(geo_cfg.get("us", 0.7)) >= 0.5
        econ_pool.sort(
            key=lambda r: (r["score"], (r["region"] == "us") if prefer_us else (r["region"] == "global"), -r["tier"], r["published"]),
            reverse=True,
        )
        for ev in econ_pool:
            if len(selected_econ) >= econ_max:
                break
            if _is_near_duplicate_story(ev, selected_econ):
                continue
            selected_econ.append(ev)
            econ_ids.add(ev["id"])

    # 2. Stock of the Day + Other Notable Movers
    selected_movers: list[dict] = []
    if "stock_of_the_day" in enabled_sections:
        mover_pool = [
            r for r in scored_records
            if r["topic"] == "Stock_Mover" and r["score"] >= sotd_min
        ]
        mover_pool.sort(
            key=lambda r: (
                r["score"] + (0.5 if r.get("preferred_sector") else 0.0),
                r["region"] == "us",
                -r["tier"],
                r["published"],
            ),
            reverse=True,
        )
        seen_tickers: set[str] = set()
        for mv in mover_pool:
            if len(selected_movers) >= 1 + other_movers_max:
                break
            tkr = (mv.get("ticker") or "").strip().upper()
            if tkr and tkr in seen_tickers:
                continue
            if _is_near_duplicate_story(mv, selected_movers):
                continue
            selected_movers.append(mv)
            if tkr:
                seen_tickers.add(tkr)

    featured_stock = selected_movers[0] if selected_movers else None
    other_movers = selected_movers[1 : 1 + other_movers_max]
    mover_ids = {m["id"] for m in selected_movers}
    excluded_from_main = selected_econ + selected_movers

    # 3. Main Stories by weighted topic quotas
    main_topics = set(topic_weights.keys())
    candidates = [
        r for r in scored_records
        if r["topic"] in main_topics
        and r["score"] >= 5
        and r["id"] not in econ_ids
        and r["id"] not in mover_ids
        and not _is_near_duplicate_story(r, excluded_from_main)
    ]
    candidates.sort(key=lambda r: (r["score"], -r["tier"], r["published"]), reverse=True)

    quotas: dict[str, int] = {}
    remainders = []
    allocated = 0
    for name, w in topic_weights.items():
        exact = w * max_stories
        q = int(math.floor(exact))
        quotas[name] = q
        allocated += q
        remainders.append((exact - q, name))
    for _, name in sorted(remainders, reverse=True):
        if allocated >= max_stories:
            break
        quotas[name] += 1
        allocated += 1

    def _publisher_family(rec: dict) -> str:
        src = rec.get("source") or {}
        raw = f"{src.get('publisher') or ''} {src.get('feed') or ''}".lower()
        if any(k in raw for k in ("wall street journal", "wsj", "marketwatch", "barron")):
            return "wsj"
        if "financial times" in raw or raw.startswith("ft ") or " ft " in raw:
            return "ft"
        if "bloomberg" in raw:
            return "bloomberg"
        if "reuters" in raw:
            return "reuters"
        if "economist" in raw:
            return "economist"
        if "cnbc" in raw:
            return "cnbc"
        if "bbc" in raw:
            return "bbc"
        return (src.get("publisher") or src.get("feed") or "other").strip().lower()

    selected: list[dict] = []
    used_ids: set[str] = set()
    pub_counts: Counter[str] = Counter()
    topic_added: Counter[str] = Counter()

    # Pass 1 prefers unique publishers (max 1 per outlet family), then relaxes to 2 / unlimited only if needed
    for max_per_pub in (1, 2, 99):
        for topic_name, quota in quotas.items():
            pool = [c for c in candidates if c["topic"] == topic_name and c["id"] not in used_ids]
            for c in pool:
                if topic_added[topic_name] >= quota or len(selected) >= max_stories:
                    break
                pub = _publisher_family(c)
                if pub_counts[pub] >= max_per_pub:
                    continue
                if _is_near_duplicate_story(c, selected):
                    continue
                selected.append(c)
                used_ids.add(c["id"])
                pub_counts[pub] += 1
                topic_added[topic_name] += 1
        if len(selected) >= max_stories:
            break

    if len(selected) < max_stories:
        for max_per_pub in (1, 2, 99):
            for c in candidates:
                if len(selected) >= max_stories:
                    break
                if c["id"] in used_ids:
                    continue
                pub = _publisher_family(c)
                if pub_counts[pub] >= max_per_pub:
                    continue
                if _is_near_duplicate_story(c, selected):
                    continue
                selected.append(c)
                used_ids.add(c["id"])
                pub_counts[pub] += 1
            if len(selected) >= max_stories:
                break

    # Enforce requested US vs Global split
    global_count = sum(1 for s in selected if s["region"] == "global")
    if global_count < min_global and selected:
        us_topics = {s["topic"] for s in selected if s["region"] == "us"}
        global_pool = [c for c in candidates if c["region"] == "global" and c["id"] not in used_ids]
        global_pool.sort(
            key=lambda r: (r["topic"] in us_topics, r["score"], -r["tier"], r["published"]),
            reverse=True,
        )
        for g in global_pool:
            if global_count >= min_global:
                break
            if _is_near_duplicate_story(g, selected):
                continue
            topic_counts_sel = Counter(s["topic"] for s in selected)
            same_topic_us = sorted(
                [s for s in selected if s["region"] == "us" and s["topic"] == g["topic"]],
                key=lambda r: (r["score"], -r["tier"]),
            )
            surplus_us = sorted(
                [s for s in selected if s["region"] == "us" and topic_counts_sel[s["topic"]] > 1],
                key=lambda r: (r["score"], -r["tier"]),
            )
            any_us = sorted(
                [s for s in selected if s["region"] == "us"],
                key=lambda r: (r["score"], -r["tier"]),
            )
            victim = (same_topic_us or surplus_us or any_us or [None])[0]
            if victim is None:
                break
            selected.remove(victim)
            used_ids.remove(victim["id"])
            selected.append(g)
            used_ids.add(g["id"])
            global_count += 1

    selected.sort(key=lambda r: (r["score"], -r["tier"], r["published"]), reverse=True)
    final_main = selected[:max_stories]

    # 4. Sports (any user-selected teams + optional team sales)
    qualifying_sports: list[dict] = []
    if "sports" in enabled_sections and user.sports_teams:
        sp_pool = [
            r for r in scored_records
            if r["topic"] == "Sports_Team_News" and r["score"] >= user.sports_min_score
        ]
        sp_pool.sort(key=lambda r: (r["score"], -r["tier"]), reverse=True)
        for sp in sp_pool:
            if len(qualifying_sports) >= 3:
                break
            if not _is_near_duplicate_story(sp, qualifying_sports):
                qualifying_sports.append(sp)

    qualifying_sales: list[dict] = []
    if "sports" in enabled_sections and user.include_team_sales:
        sales_pool = [
            r for r in scored_records
            if r["topic"] == "Sports_Team_Sales" and r["score"] >= 7
        ]
        sales_pool.sort(key=lambda r: (r["score"], -r["tier"]), reverse=True)
        for ts in sales_pool[:2]:
            if not _is_near_duplicate_story(ts, qualifying_sales):
                qualifying_sales.append(ts)

    # 5. Misc / Culture items
    qualifying_misc: list[dict] = []
    if "misc" in enabled_sections and user.misc_topics:
        misc_pool = [
            r for r in scored_records
            if r["topic"] == "Misc_Interest"
            and r["score"] >= 7
            and r["id"] not in used_ids
        ]
        misc_pool.sort(key=lambda r: (r["score"], -r["tier"], r["published"]), reverse=True)
        for mc in misc_pool:
            if len(qualifying_misc) >= 3:
                break
            if not _is_near_duplicate_story(mc, qualifying_misc + final_main):
                qualifying_misc.append(mc)

    us_cnt = sum(1 for s in final_main if s["region"] == "us")
    gl_cnt = sum(1 for s in final_main if s["region"] == "global")

    return {
        "economic_events": selected_econ,
        "econ_min_score": econ_min,
        "stock_of_the_day": featured_stock,
        "other_movers": other_movers,
        "stock_min_score": sotd_min,
        "main_stories": final_main,
        "us_count": us_cnt,
        "global_count": gl_cnt,
        "sports_team_news": qualifying_sports,
        "sports_texans_astros": qualifying_sports,  # backwards compat alias
        "sports_team_sales": qualifying_sales,
        "misc_items": qualifying_misc,
        "topic_quotas": quotas,
    }


def _score_batch(
    client: LLMClient,
    batch: list[dict],
    req_scoring: str,
    sys_prompt: str,
) -> tuple[dict[str, ScoredItem], str]:
    slim_batch = [_slim_item(i + 1, item) for i, item in enumerate(batch)]
    prompt = (
        "Score every item (`i`=idx, `t`=title, `s`=snippet) and return JSON:\n"
        + json.dumps(slim_batch, ensure_ascii=False, separators=(",", ":"))
    )
    resp, model_used = client.complete_json(
        prompt=prompt,
        schema=ScoringBatchResponse,
        model=req_scoring,
        system_instruction=sys_prompt,
        thinking_level=None,
    )
    mapped: dict[str, ScoredItem] = {}
    for s in resp.items:
        if 1 <= s.idx <= len(batch):
            real_id = batch[s.idx - 1]["id"]
            mapped[real_id] = s
    return mapped, model_used


def score_for_user(
    user: UserProfile,
    items: list[dict],
    *,
    batch_size: int = 25,
    pace_seconds: float = 4.5,
    allow_lite_fallback: bool = True,
) -> dict:
    """In-process scoring entry point for multi-user runs."""
    recent_history = load_recent_history(user.email)
    filtered_items: list[dict] = []
    skipped_repeats = 0
    for itm in items:
        is_dup, _ = is_duplicate_of_history(itm, recent_history)
        if is_dup:
            skipped_repeats += 1
        else:
            filtered_items.append(itm)

    req_scoring = get_scoring_model()
    num_batches = math.ceil(len(filtered_items) / batch_size) if filtered_items else 0
    print(f"User profile       : {user.name} <{user.email}> ({user.newsletter_title})")
    print(f"Prior history      : {len(recent_history)} recent items ({skipped_repeats} repeats skipped)")
    print(f"Items to score     : {len(filtered_items)} across {num_batches} batch(es)")

    client = LLMClient(allow_lite_fallback=allow_lite_fallback)
    sys_prompt = _build_system_prompt(user, recent_history=recent_history)
    item_by_id = {i["id"]: i for i in filtered_items}

    scored_map: dict[str, ScoredItem] = {}
    last_scoring_model = req_scoring
    for b_idx in range(num_batches):
        if b_idx > 0 and pace_seconds > 0:
            time.sleep(pace_seconds)
        batch = filtered_items[b_idx * batch_size : (b_idx + 1) * batch_size]
        batch_mapped, last_scoring_model = _score_batch(client, batch, req_scoring, sys_prompt)
        scored_map.update(batch_mapped)
        print(f"  Batch {b_idx + 1}/{num_batches} ({last_scoring_model}): {len(batch_mapped)}/{len(batch)} scored")

    main_topics_map = {t["name"].lower(): t["name"] for t in user.topics}
    scored_records = []
    for item_id, raw in item_by_id.items():
        s = scored_map.get(item_id)
        if not s:
            continue
        scored_records.append({
            "id": item_id,
            "title": raw.get("title", ""),
            "link": raw.get("link", ""),
            "source": raw.get("source", {}),
            "category": raw.get("category", ""),
            "tier": raw.get("tier", 3),
            "published": raw.get("published", ""),
            "snippet": raw.get("snippet", ""),
            "topic": _normalize_topic(s.topic, main_topics_map),
            "region": s.region,
            "score": s.score,
            "ticker": (s.ticker or "").strip().upper() or None,
            "preferred_sector": bool(s.preferred_sector),
            "misc_category": (s.misc_category or "").strip() or None,
            "reason": s.reason,
        })

    selection = select_articles(scored_records, user)
    print(
        f"Selected           : {len(selection['main_stories'])} main stories, "
        f"{len(selection['economic_events'])} econ events, "
        f"SOTD={'yes' if selection['stock_of_the_day'] else 'no'}, "
        f"{len(selection['sports_team_news'])} sports, {len(selection['misc_items'])} misc"
    )
    return {"scored": scored_records, "selection": selection}


def score_shared_pool(
    users: list[UserProfile],
    items: list[dict],
    *,
    batch_size: int = 60,
    pace_seconds: float = 2.0,
    allow_lite_fallback: bool = True,
    edition_date: str | None = None,
    client: LLMClient | None = None,
) -> list[dict]:
    """Cost-controlled Stage 3a: Score the unified news pool ONCE across all due subscribers.

    Uses zero subscriber PII (no names/emails), strips obvious slop deterministically before
    calling the LLM, reuses same-day scored articles from `daily_story_cards` across timezone
    runs, and classifies only brand-new articles in compact batches.
    """
    if not items:
        return []

    # Build deduplicated union of topics, misc topics, and sports teams across all due users
    seen_topics: dict[str, dict] = {}
    seen_misc: dict[str, dict] = {}
    all_sports_teams: set[str] = set()
    any_team_sales = False

    for u in users:
        for t in u.topics:
            key = t["name"].strip().lower()
            if key not in seen_topics:
                seen_topics[key] = {"name": t["name"].strip(), "weight": 0.1, "focus": list(t.get("focus") or [])}
        for m in u.misc_topics:
            key = m["name"].strip().lower()
            if key not in seen_misc:
                seen_misc[key] = {"name": m["name"].strip(), "focus": list(m.get("focus") or [])}
        for tm in u.sports_teams:
            all_sports_teams.add(tm)
        if u.include_team_sales:
            any_team_sales = True

    union_topics = list(seen_topics.values()) or [{"name": "Markets", "weight": 1.0, "focus": []}]
    union_misc = list(seen_misc.values())

    # Construct a PII-free synthetic union profile to reuse `_build_system_prompt`
    from user_profile import profile_from_dict
    union_profile = profile_from_dict(
        {
            "user": {"name": "Reader", "email": "shared@internal.local", "timezone": "America/New_York"},
            "newsletter_title": "Shared Briefing Pool",
            "topics": union_topics,
            "misc_topics": union_misc,
            "sports": {
                "teams": sorted(all_sports_teams),
                "include_team_sales": any_team_sales,
                "include_game_recaps": bool(all_sports_teams),
                "min_score": 8,
            },
        },
        user_id="shared_pool",
    )

    # Zero-token deterministic pre-filter: strip obvious clickbait/advice/podcast slop before LLM scoring
    slop_re = re.compile(
        r"\b(moneyist|weekend reads|mad money|jim cramer|cramer says|promo code|coupon|buying guide|"
        r"buyer's guide|best credit card|horoscope|wordle|crossword|podcast:|watch live|live blog|unboxing)\b",
        re.IGNORECASE,
    )
    clean_items = [
        it for it in items
        if len((it.get("title") or "").strip()) >= 20
        and not slop_re.search(f"{it.get('title', '')} {it.get('snippet', '')}")
    ]
    if len(clean_items) < len(items):
        print(f"[SHARED SCORING] Pre-filtered {len(items) - len(clean_items)} obvious slop items (0 LLM tokens).")
    items = clean_items or items

    # Pre-cap unified item pool to the top 120 freshest, feed-balanced articles so scoring
    # finishes in <=2 fast batches instead of burning 14+ LLM calls on redundant RSS noise.
    max_pool_items = 120
    if len(items) > max_pool_items:
        by_feed: dict[str, list[dict]] = {}
        for it in sorted(
            items,
            key=lambda x: (-(x.get("tier") or 3), x.get("published") or ""),
            reverse=True,
        ):
            src = it.get("source") or {}
            fkey = (src.get("feed") or src.get("publisher") or it.get("category") or "other").strip().lower()
            by_feed.setdefault(fkey, []).append(it)
        balanced_items: list[dict] = []
        feed_keys = list(by_feed.keys())
        while len(balanced_items) < max_pool_items:
            added_any = False
            for fk in feed_keys:
                bucket = by_feed[fk]
                if bucket:
                    balanced_items.append(bucket.pop(0))
                    added_any = True
                    if len(balanced_items) >= max_pool_items:
                        break
            if not added_any:
                break
        print(f"[SHARED SCORING] Trimmed {len(items)} clean items -> {len(balanced_items)} feed-balanced candidates across {len(feed_keys)} feeds.")
        items = balanced_items

    item_by_id = {i["id"]: i for i in items}
    scored_map: dict[str, ScoredItem] = {}

    # Cross-timezone same-day score cache (0 LLM tokens for articles already scored earlier today)
    cached_cards: dict[tuple[str, str], dict] = {}
    if edition_date:
        try:
            from db_store import load_story_cards_db

            cached_cards = load_story_cards_db(edition_date)
        except Exception:
            cached_cards = {}

    uncached_items: list[dict] = []
    for idx_i, raw in enumerate(items, 1):
        hit = cached_cards.get(("scored", raw["id"]))
        if hit and isinstance(hit.get("topic"), str) and hit.get("region") in ("us", "global"):
            scored_map[raw["id"]] = ScoredItem(
                idx=idx_i,
                topic=hit["topic"],
                region=hit["region"],
                score=int(hit.get("score", 0)),
                ticker=hit.get("ticker"),
                preferred_sector=bool(hit.get("preferred_sector", False)),
                misc_category=hit.get("misc_category"),
                reason=str(hit.get("reason") or ""),
            )
        else:
            uncached_items.append(raw)

    cache_hits = len(items) - len(uncached_items)
    if cache_hits > 0:
        print(f"[SHARED SCORING] Reused {cache_hits}/{len(items)} same-day cached scores (0 LLM tokens); scoring {len(uncached_items)} new item(s).")

    if uncached_items:
        req_scoring = get_scoring_model()
        num_batches = math.ceil(len(uncached_items) / batch_size)
        print(f"\n[SHARED SCORING] Scoring {len(uncached_items)} new items ONCE across {num_batches} batch(es) for {len(users)} due subscriber(s)...")

        active_client = client or LLMClient(allow_lite_fallback=allow_lite_fallback)
        sys_prompt = _build_system_prompt(union_profile, recent_history=[])
        new_cards_to_save: list[tuple[str, str, dict]] = []
        last_model_used = req_scoring

        for b_idx in range(num_batches):
            if b_idx > 0 and pace_seconds > 0:
                time.sleep(pace_seconds)
            batch = uncached_items[b_idx * batch_size : (b_idx + 1) * batch_size]
            try:
                batch_mapped, last_model_used = _score_batch(active_client, batch, req_scoring, sys_prompt)
                scored_map.update(batch_mapped)
                print(f"  [SHARED] Batch {b_idx + 1}/{num_batches} ({last_model_used}): {len(batch_mapped)}/{len(batch)} scored")
                for aid, s_obj in batch_mapped.items():
                    new_cards_to_save.append((
                        "scored",
                        aid,
                        {
                            "topic": s_obj.topic,
                            "region": s_obj.region,
                            "score": s_obj.score,
                            "ticker": s_obj.ticker,
                            "preferred_sector": bool(s_obj.preferred_sector),
                            "misc_category": s_obj.misc_category,
                            "reason": s_obj.reason,
                        },
                    ))
            except Exception as err:
                print(f"  [SHARED FALLBACK] LLM scoring unavailable on batch {b_idx + 1}/{num_batches} ({str(err)[:120]}); using deterministic zero-LLM scorer.")
                cat_to_topic = {
                    "markets": "Markets", "macro": "Markets", "regulatory": "Markets", "global": "Markets",
                    "energy": "Energy", "power_utilities": "Energy", "energy_deals": "Energy",
                    "ai_tech": "Tech/AI", "ai_infra": "Tech/AI", "ai_deals": "Tech/AI",
                    "healthcare": "Healthcare", "defense": "Defense", "consumer": "Consumer",
                    "fintech": "Financial Services/Fintech", "real_estate": "Real Estate",
                    "industrials": "Industrials", "geopolitics": "Geopolitics",
                    "crypto": "Crypto", "climate": "Climate/Renewables",
                }
                valid_topic_names = [t["name"] for t in union_topics]
                signal_re = re.compile(
                    r"(\$\d|\d+%|fed|federal reserve|ecb|cpi|inflation|tariff|sanction|merger|acquisition|earnings|ipo|fda|pentagon|opec|semiconductor|oil|lng)",
                    re.IGNORECASE,
                )
                global_re = re.compile(
                    r"\b(europe|eu|ecb|china|beijing|japan|boj|uk|britain|london|opec|middle east|ukraine|russia|global|india|germany|france)\b",
                    re.IGNORECASE,
                )
                for i, raw in enumerate(batch, 1):
                    title = (raw.get("title") or "").strip()
                    snippet = (raw.get("snippet") or "").strip()
                    text = f"{title} {snippet}"
                    cat = (raw.get("category") or "").strip().lower()
                    mapped_topic = cat_to_topic.get(cat, valid_topic_names[0] if valid_topic_names else "Markets")
                    if mapped_topic.lower() not in {v.lower() for v in valid_topic_names}:
                        mapped_topic = valid_topic_names[0] if valid_topic_names else "Markets"
                    tier = int(raw.get("tier") or 2)
                    base_score = 7 if tier == 1 else 6
                    if signal_re.search(text):
                        base_score = min(9, base_score + 1)
                    region = "global" if global_re.search(text) else "us"
                    scored_map[raw["id"]] = ScoredItem(
                        idx=i,
                        topic=mapped_topic,
                        region=region,
                        score=base_score,
                        ticker=None,
                        preferred_sector=False,
                        misc_category=None,
                        reason="",
                    )

        if edition_date and new_cards_to_save:
            try:
                from db_store import save_story_cards_db

                save_story_cards_db(edition_date, new_cards_to_save, model_used=last_model_used)
            except Exception:
                pass

    main_topics_map = {t["name"].lower(): t["name"] for t in union_topics}
    shared_records: list[dict] = []
    for item_id, raw in item_by_id.items():
        s = scored_map.get(item_id)
        if not s:
            continue
        shared_records.append({
            "id": item_id,
            "title": raw.get("title", ""),
            "link": raw.get("link", ""),
            "source": raw.get("source", {}),
            "category": raw.get("category", ""),
            "tier": raw.get("tier", 3),
            "published": raw.get("published", ""),
            "snippet": raw.get("snippet", ""),
            "topic": _normalize_topic(s.topic, main_topics_map),
            "region": s.region,
            "score": s.score,
            "ticker": (s.ticker or "").strip().upper() or None,
            "preferred_sector": bool(s.preferred_sector),
            "misc_category": (s.misc_category or "").strip() or None,
            "reason": s.reason,
        })
    return shared_records


def select_for_user_from_shared(
    user: UserProfile,
    shared_scored: list[dict],
) -> dict:
    """Deterministic per-user selection from the shared scored pool (0 LLM calls)."""
    recent_history = load_recent_history(user.email)
    user_topic_map = {t["name"].lower(): t["name"] for t in user.topics}
    ignore_terms = [x.strip().lower() for x in (user.ignore or []) if x and len(x.strip()) >= 3]
    user_teams_low = [tm.lower() for tm in user.sports_teams]
    user_misc_low = {m["name"].lower() for m in user.misc_topics}

    eligible_records: list[dict] = []
    for rec in shared_scored:
        is_dup, _ = is_duplicate_of_history(rec, recent_history)
        if is_dup:
            continue
        text_blob = f"{rec.get('title', '')} {rec.get('snippet', '')}".lower()
        if ignore_terms and any(term in text_blob for term in ignore_terms):
            continue

        topic = rec["topic"]
        if topic == "Sports_Team_News":
            if not user_teams_low or not any(
                tm in text_blob or tm.split()[-1] in text_blob for tm in user_teams_low
            ):
                continue
        elif topic == "Misc_Interest":
            mc = (rec.get("misc_category") or "").lower()
            if user_misc_low and mc and mc not in user_misc_low:
                continue
        elif topic not in ("Economic_Event", "Stock_Mover", "Sports_Team_Sales", "Ignore"):
            mapped = user_topic_map.get(topic.lower())
            if not mapped:
                continue
            rec = {**rec, "topic": mapped}

        eligible_records.append(rec)

    selection = select_articles(eligible_records, user)
    return {"scored": eligible_records, "selection": selection}


def main():
    parser = argparse.ArgumentParser(description="Stage 3 batched scoring & selection")
    parser.add_argument("--profile", type=str, default=str(DEFAULT_PROFILE_PATH))
    parser.add_argument("--batch-size", type=int, default=25)
    parser.add_argument("--pace-seconds", type=float, default=4.5)
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--output", type=str, default=str(OUT_PATH))
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--allow-lite-fallback", action="store_true", default=True)
    parser.add_argument("--no-lite-fallback", dest="allow_lite_fallback", action="store_false")
    args = parser.parse_args()

    user = load_user(args.profile)
    with open(ITEMS_PATH, "r", encoding="utf-8") as f:
        items = json.load(f)
    if args.limit:
        items = items[: args.limit]

    result = score_for_user(
        user,
        items,
        batch_size=args.batch_size,
        pace_seconds=args.pace_seconds,
        allow_lite_fallback=args.allow_lite_fallback,
    )
    if not args.dry_run:
        out_p = Path(args.output)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        out_p.write_text(json.dumps(result, indent=2), encoding="utf-8")
        print(f"Wrote {out_p}")


if __name__ == "__main__":
    main()
