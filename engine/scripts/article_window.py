"""Stage 2c – Match and rank fetched articles inside the window per market asset.

Reads config/feeds.yaml and config/profile.json from the project root.
  - Reads delivery.time_et from profile.json (never hardcoded).
  - Indexes (group: index): consider markets/macro feeds inside the window,
    rank by relevance terms (stocks, equities, Wall Street, S&P, Nasdaq, Dow,
    futures, Fed, rates, earnings, Nvidia, AI), keep top 10 per index.
  - Commodities (group: commodity): require at least one asset-specific term
    (oil, crude, WTI, Brent, OPEC, barrel, refinery, Hormuz, tanker;
    "natural gas", LNG, "Henry Hub"; gold, bullion; silver), use booster terms
    (Iran, Ukraine, sanctions, Fed, dollar, yields, and driver keywords without
    standalone "storage") only as boosters, exclude cooking-oil false positives,
    rank by number of matched terms, keep top 10.

Reads  data/fetched_items.json
Writes data/article_matches.json
"""

import json
import re
import sys
from datetime import datetime, time, timedelta
from pathlib import Path

import pytz
import yaml
from dateutil import parser as dateparser

PROJECT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from market_calendar import is_us_trading_day, prior_trading_day

CONFIG_PATH = PROJECT_ROOT / "config" / "feeds.yaml"
MANIFEST_PATH = PROJECT_ROOT / "data" / "runtime_manifest.json"
PROFILE_PATH = PROJECT_ROOT / "config" / "profile.json"
DATA_PATH = PROJECT_ROOT / "data" / "fetched_items.json"
MARKET_PATH = PROJECT_ROOT / "data" / "market_data.json"
OUT_PATH = PROJECT_ROOT / "data" / "article_matches.json"
NY_TZ = pytz.timezone("America/New_York")

if MANIFEST_PATH.is_file():
    cfg = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    assets = cfg.get("market_assets", [])
    feeds = cfg.get("feeds", [])
else:
    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        cfg = yaml.safe_load(f)
    assets = cfg.get("market_data", {}).get("assets", [])
    feeds = cfg.get("feeds", [])

DELIVERY_TIME_ET_STR = "10:30"
if PROFILE_PATH.is_file():
    with open(PROFILE_PATH, "r", encoding="utf-8") as f:
        profile = json.load(f)
    DELIVERY_TIME_ET_STR = profile.get("delivery", {}).get("time_et") or "10:30"
_dh, _dm = (int(x) for x in DELIVERY_TIME_ET_STR.split(":"))
DELIVERY_TIME_ET = time(_dh, _dm)

INDEX_CATEGORIES = {"markets", "macro", "global"}
index_feed_names = {
    f["name"] for f in feeds if f.get("category") in INDEX_CATEGORIES
}

INDEX_RELEVANCE_TERMS = [
    "stocks", "equities", "Wall Street", "S&P", "Nasdaq", "Dow", "Russell",
    "FTSE", "Nikkei", "STOXX", "Treasury", "yields", "dollar",
    "futures", "Fed", "rates", "earnings", "Nvidia", "AI",
]

# Required asset-specific terms per commodity (at least 1 must match)
COMMODITY_REQUIRED_TERMS = {
    "CL=F": ["WTI", "crude", "oil", "OPEC", "barrel", "refinery", "Hormuz", "tanker"],
    "BZ=F": ["Brent", "crude", "oil", "OPEC", "barrel", "refinery", "Hormuz", "tanker"],
    "NG=F": ["natural gas", "LNG", "Henry Hub"],
    "GC=F": ["gold", "bullion", "metals"],
    "SI=F": ["silver", "metals", "precious metals", "bullion", "gold"],
    "HG=F": ["copper", "industrial metals", "mining"],
    "BTC-USD": ["bitcoin", "BTC", "crypto"],
    "ETH-USD": ["ethereum", "ETH", "ether", "crypto"],
}

COMMON_BOOSTERS = ["Iran", "Ukraine", "sanctions", "Fed", "dollar", "yields"]
DROPPED_KEYWORDS = {"storage"}

COOKING_OIL_PHRASES = re.compile(
    r"\b(soy\s+oil|soybean\s+oil|palm\s+oil|olive\s+oil|vegetable\s+oil|"
    r"corn\s+oil|canola\s+oil|cooking\s+oil|sunflower\s+oil|rapeseed\s+oil)\b",
    re.IGNORECASE,
)


def _compile_word_patterns(terms):
    seen = set()
    pats = []
    for t in terms:
        key = t.lower()
        if key not in seen:
            seen.add(key)
            pats.append((t, re.compile(r"\b" + re.escape(t) + r"\b", re.IGNORECASE)))
    return pats


def _default_window(now_ny):
    """Prior US trading session 4:00 PM ET close -> today 9:30 AM ET (or now if pre-open)."""
    d = prior_trading_day(now_ny.date())
    start = NY_TZ.localize(datetime.combine(d, time(16, 0, 0)))
    today_open = NY_TZ.localize(datetime.combine(now_ny.date(), time(9, 30, 0)))
    if is_us_trading_day(now_ny.date()) and now_ny >= today_open:
        end = today_open
    else:
        end = now_ny
    return start, end


def _resolve_window(items):
    now_ny = datetime.now(NY_TZ)
    item_dts = [dateparser.parse(i["published"]) for i in items if i.get("published")]
    min_item = min(item_dts) if item_dts else None
    max_item = max(item_dts) if item_dts else None

    if MARKET_PATH.is_file():
        with open(MARKET_PATH, "r", encoding="utf-8") as f:
            mkt = json.load(f)
        valid = [r for r in mkt if r.get("close_ts") and r.get("open_ts")]
        if valid:
            m_start = min(dateparser.parse(r["close_ts"]) for r in valid)
            m_end = max(dateparser.parse(r["open_ts"]) for r in valid)
            is_current_day = (m_end.astimezone(NY_TZ).date() == now_ny.date())
            if is_current_day and min_item and max_item and not (m_end < min_item or m_start > max_item):
                return m_start, m_end, "market_data.json"

    start, end = _default_window(now_ny)
    return start, end, "prior_close_to_open/now (market_data.json pre-open or stale)"


def main():
    if not DATA_PATH.is_file():
        print(f"Fetched items not found at {DATA_PATH}. Run fetch_feeds.py first.")
        sys.exit(1)

    with open(DATA_PATH, "r", encoding="utf-8") as f:
        items = json.load(f)

    win_start, win_end, win_source = _resolve_window(items)
    in_window = [
        item for item in items
        if win_start <= dateparser.parse(item["published"]) <= win_end
    ]

    print(f"Feed count: {len(feeds)}")
    print(f"Delivery time (ET) from profile.json: {DELIVERY_TIME_ET.strftime('%H:%M')}")
    print(f"Window source: {win_source}")
    print(f"Window start : {win_start.isoformat()}")
    print(f"Window end   : {win_end.isoformat()}")
    print(f"Articles loaded: {len(items)}  |  In window: {len(in_window)}\n")

    index_rel_pats = _compile_word_patterns(INDEX_RELEVANCE_TERMS)

    matches = {}
    for asset in assets:
        name = asset["name"]
        ticker = asset.get("ticker", "")
        group = asset.get("group", "")

        scored = []
        if group == "index":
            for item in in_window:
                feed_name = item.get("source", {}).get("feed", "")
                if feed_name not in index_feed_names:
                    continue
                title = item.get("title", "")
                text = f"{title} {item.get('snippet', '')}"
                rel_hits = sum(1 for _, p in index_rel_pats if p.search(text))
                title_hits = sum(1 for _, p in index_rel_pats if p.search(title))
                score = rel_hits + title_hits
                if rel_hits > 0:
                    scored.append((score, rel_hits, item.get("published", ""), item))
        else:
            req_terms = COMMODITY_REQUIRED_TERMS.get(ticker, [name])
            req_pats = _compile_word_patterns(req_terms)
            cfg_kws = [
                kw for kw in asset.get("keywords", [])
                if kw.lower() not in DROPPED_KEYWORDS
            ]
            req_lower = {t.lower() for t in req_terms}
            booster_terms = [
                t for t in (cfg_kws + COMMON_BOOSTERS)
                if t.lower() not in req_lower
            ]
            booster_pats = _compile_word_patterns(booster_terms)

            for item in in_window:
                title = item.get("title", "")
                raw_text = f"{title} {item.get('snippet', '')}"
                clean_title = COOKING_OIL_PHRASES.sub(" ", title) if ticker in ("CL=F", "BZ=F") else title
                clean_text = COOKING_OIL_PHRASES.sub(" ", raw_text) if ticker in ("CL=F", "BZ=F") else raw_text

                req_hits = [t for t, p in req_pats if p.search(clean_text)]
                if not req_hits:
                    continue
                boost_hits = [t for t, p in booster_pats if p.search(clean_text)]
                title_req_hits = sum(1 for _, p in req_pats if p.search(clean_title))
                score = (2 * len(req_hits)) + len(boost_hits) + title_req_hits
                scored.append((score, len(req_hits) + len(boost_hits), item.get("published", ""), item))

        scored.sort(key=lambda x: (x[0], x[1], x[2]), reverse=True)
        top_items = [x[3] for x in scored[:10]]
        matches[name] = [m["id"] for m in top_items]

        print(f"Asset: {name} ({ticker}) -> {len(scored)} matched, kept top {len(top_items)}")
        for sc, hits, _, sample in scored[:5]:
            print(f"  - [score={sc}, terms={hits}] {sample['title']}")
        if not top_items:
            print("  (none)")
        print()

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(matches, f, indent=2)
    print(f"Wrote {OUT_PATH}")


if __name__ == "__main__":
    main()
