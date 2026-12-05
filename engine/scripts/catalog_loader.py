"""Catalog loader & dynamic feed/asset/sports union builder for multi-user runs."""

from __future__ import annotations

from pathlib import Path
from typing import Any
from urllib.parse import quote_plus

import yaml

ENGINE_ROOT = Path(__file__).resolve().parents[1]
CATALOG_PATH = ENGINE_ROOT / "config" / "catalog.yaml"
RUNTIME_MANIFEST_PATH = ENGINE_ROOT / "data" / "runtime_manifest.json"

VETTED_OUTLETS_QUERY = "(site:reuters.com OR site:bloomberg.com OR site:wsj.com OR site:ft.com OR site:cnbc.com OR site:apnews.com)"
MISC_VETTED_QUERY = "(site:variety.com OR site:billboard.com OR site:hollywoodreporter.com OR site:rollingstone.com OR site:ign.com OR site:theverge.com OR site:arstechnica.com OR site:reuters.com OR site:bloomberg.com)"


def load_catalog() -> dict[str, Any]:
    with open(CATALOG_PATH, "r", encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


def _canonical_topic_key(name: str, catalog_topics: dict[str, Any]) -> str | None:
    low = name.strip().lower()
    aliases = {
        "ai/tech": "Tech/AI",
        "ai & tech": "Tech/AI",
        "tech": "Tech/AI",
        "ai": "Tech/AI",
        "technology": "Tech/AI",
        "finance": "Financial Services/Fintech",
        "fintech": "Financial Services/Fintech",
        "financial services": "Financial Services/Fintech",
        "health": "Healthcare",
        "biotech": "Healthcare",
        "pharma": "Healthcare",
        "climate": "Climate/Renewables",
        "renewables": "Climate/Renewables",
        "clean energy": "Climate/Renewables",
        "real estate & infrastructure": "Real Estate",
        "industrials & supply chain": "Industrials",
        "geopolitics & trade": "Geopolitics",
        "crypto & digital assets": "Crypto",
    }
    if low in aliases and aliases[low] in catalog_topics:
        return aliases[low]
    for k in catalog_topics:
        if k.lower() == low:
            return k
    return None


def _canonical_misc_key(name: str, catalog_misc: dict[str, Any]) -> str | None:
    low = name.strip().lower()
    aliases = {
        "movies": "Movies & TV",
        "film": "Movies & TV",
        "tv": "Movies & TV",
        "entertainment": "Movies & TV",
        "science": "Science & Space",
        "space": "Science & Space",
        "video games": "Gaming",
        "games": "Gaming",
    }
    if low in aliases and aliases[low] in catalog_misc:
        return aliases[low]
    for k in catalog_misc:
        if k.lower() == low:
            return k
    return None


def build_custom_topic_feeds(
    topic_name: str,
    focus_terms: list[str] | None = None,
    search_terms: list[str] | None = None,
) -> list[dict[str, Any]]:
    """Generate vetted-outlet + precision keyword RSS feeds for a custom topic."""
    clean_name = topic_name.strip()
    slug = "".join(c if c.isalnum() else "_" for c in clean_name.lower()).strip("_") or "custom"
    kws = [k.strip() for k in (search_terms or []) if k and k.strip()][:5]

    feeds: list[dict[str, Any]] = []
    # 1. Vetted major financial/news outlets query
    if kws:
        or_clause = " OR ".join(f'"{k}"' if " " in k else k for k in kws[:4])
        vetted_q = quote_plus(f'{VETTED_OUTLETS_QUERY} ("{clean_name}" OR {or_clause}) when:2d')
    else:
        vetted_q = quote_plus(f'{VETTED_OUTLETS_QUERY} "{clean_name}" when:2d')
    feeds.append({
        "name": f"{clean_name} (vetted)",
        "url": f"https://news.google.com/rss/search?q={vetted_q}&hl=en-US&gl=US&ceid=US:en",
        "category": f"topic_{slug}",
        "tier": 2,
    })

    # 2. Niche/trade precision query combining topic name + user-specified entities/keywords
    if kws:
        or_clause = " OR ".join(f'"{k}"' if " " in k else k for k in kws[:4])
        niche_q = quote_plus(f'"{clean_name}" ({or_clause}) when:2d')
        feeds.append({
            "name": f"{clean_name} (focused)",
            "url": f"https://news.google.com/rss/search?q={niche_q}&hl=en-US&gl=US&ceid=US:en",
            "category": f"topic_{slug}",
            "tier": 2,
        })
    return feeds


def build_custom_misc_feed(misc_name: str, search_terms: list[str] | None = None) -> dict[str, Any]:
    clean_name = misc_name.strip()
    kws = [k.strip() for k in (search_terms or []) if k and k.strip()][:4]
    if kws:
        or_clause = " OR ".join(f'"{k}"' if " " in k else k for k in kws)
        q = quote_plus(f'"{clean_name}" ({or_clause}) when:2d')
    else:
        q = quote_plus(f'{MISC_VETTED_QUERY} "{clean_name}" when:2d')
    slug = "".join(c if c.isalnum() else "_" for c in clean_name.lower()).strip("_") or "misc"
    return {
        "name": f"{clean_name} (misc)",
        "url": f"https://news.google.com/rss/search?q={q}&hl=en-US&gl=US&ceid=US:en",
        "category": f"misc_{slug}",
        "tier": 2,
    }


def build_sports_team_feed(team_name: str) -> dict[str, Any]:
    q = quote_plus(f'"{team_name.strip()}" when:5d')
    slug = "".join(c if c.isalnum() else "_" for c in team_name.lower()).strip("_") or "team"
    return {
        "name": f"{team_name.strip()} Major Moves",
        "url": f"https://news.google.com/rss/search?q={q}&hl=en-US&gl=US&ceid=US:en",
        "category": f"sports_team_{slug}",
        "team_name": team_name.strip(),
        "tier": 2,
    }


def build_runtime_manifest(users: list[Any]) -> dict[str, Any]:
    """Compute the deduplicated union of RSS feeds, market assets, and ESPN sports teams across `users`."""
    cat = load_catalog()
    cat_topics = cat.get("topics", {})
    cat_misc = cat.get("misc_topics", {})
    cat_assets = cat.get("market_assets", [])
    cat_teams = cat.get("sports_teams", [])

    asset_by_id = {a["id"].lower(): a for a in cat_assets}
    asset_by_ticker = {a["ticker"].upper(): a for a in cat_assets}
    asset_by_name = {a["name"].lower(): a for a in cat_assets}

    team_by_name = {t["name"].lower(): t for t in cat_teams}

    feeds_by_url: dict[str, dict[str, Any]] = {}
    selected_assets_by_ticker: dict[str, dict[str, Any]] = {}
    sports_recap_targets: dict[str, dict[str, Any]] = {}
    sports_team_names: set[str] = set()

    def _add_feed(f: dict[str, Any]) -> None:
        url = (f.get("url") or "").strip()
        if url and url not in feeds_by_url:
            feeds_by_url[url] = dict(f)

    # Always include base Markets feeds so indexes/macro context & Stock of the Day are populated
    for f in cat_topics.get("Markets", {}).get("feeds", []):
        _add_feed(f)

    for u in users:
        # 1. Topics
        for t in u.topics:
            tname = (t.get("name") or "").strip()
            if not tname:
                continue
            canon = _canonical_topic_key(tname, cat_topics)
            if canon:
                for f in cat_topics[canon].get("feeds", []):
                    _add_feed(f)
            else:
                for cf in build_custom_topic_feeds(
                    tname,
                    t.get("focus", []),
                    t.get("search_terms", []),
                ):
                    _add_feed(cf)

        # 2. Market assets (indexes + commodities)
        for token in u.selected_indexes + u.selected_commodities:
            key = str(token).strip()
            found = (
                asset_by_id.get(key.lower())
                or asset_by_ticker.get(key.upper())
                or asset_by_name.get(key.lower())
            )
            if found:
                selected_assets_by_ticker[found["ticker"]] = dict(found)

        # 3. Sports teams (news feeds + ESPN recaps)
        for team in u.sports_teams:
            tname = str(team).strip()
            if not tname:
                continue
            sports_team_names.add(tname)
            _add_feed(build_sports_team_feed(tname))
            # Match against ESPN catalog for prior-day game recap
            matched = team_by_name.get(tname.lower())
            if not matched:
                # Partial match (e.g. "Heat" -> "Miami Heat", "Texans" -> "Houston Texans")
                for cname, cobj in team_by_name.items():
                    if tname.lower() in cname or cname.endswith(tname.lower()):
                        matched = cobj
                        break
            if matched and u.include_game_recaps:
                sports_recap_targets[matched["name"]] = dict(matched)

        if u.include_team_sales:
            _add_feed({
                "name": "Sports Team Sales (vetted)",
                "url": "https://news.google.com/rss/search?q=(site%3Areuters.com+OR+site%3Aespn.com+OR+site%3Awsj.com)%20(%22agrees+to+sell%22+OR+%22sale+of%22)%20(NFL%20OR%20NBA%20OR%20MLB%20OR%20NHL)%20team%20when%3A1d&hl=en-US&gl=US&ceid=US:en",
                "category": "sports_deals",
                "tier": 3,
            })

        # 4. Misc / Lifestyle topics (Music, Movies & TV, Gaming, Science & Space, custom)
        for m in u.misc_topics:
            mname = (m.get("name") if isinstance(m, dict) else str(m)).strip()
            if not mname:
                continue
            canon_m = _canonical_misc_key(mname, cat_misc)
            if canon_m:
                for f in cat_misc[canon_m].get("feeds", []):
                    _add_feed(f)
            else:
                search_terms = m.get("search_terms", []) if isinstance(m, dict) else []
                _add_feed(build_custom_misc_feed(mname, search_terms))

    # Preserve catalog ordering for market assets
    ordered_assets = [
        selected_assets_by_ticker[a["ticker"]]
        for a in cat_assets
        if a["ticker"] in selected_assets_by_ticker
    ]
    if not ordered_assets:
        # Sensible fallback if no assets selected
        ordered_assets = [dict(a) for a in cat_assets if a["id"] in ("sp500", "dow", "nasdaq", "wti", "gold")]

    return {
        "feeds": list(feeds_by_url.values()),
        "market_assets": ordered_assets,
        "sports_recaps": list(sports_recap_targets.values()),
        "sports_team_names": sorted(sports_team_names),
    }
