"""Stage 4 – Strict numeric fact-checker for generated digests.

Spec rule:
  The model may only state numbers that appear in the computed market data,
  HEAT_GAME_YESTERDAY, or the supplied articles. After generation, run a check
  that flags any percentage or price in the output that is not present in the
  inputs, and fail the run (do not send) if the check finds one.

Usage:
    python scripts/fact_check.py --digest data/digest.json
"""

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[1]

# Regexes to extract percentages and prices/currency figures from text
PERCENT_RE = re.compile(
    r"(?<![A-Za-z0-9])([+-]?\d+(?:,\d{3})*(?:\.\d+)?)\s*(%|percent\b|percentage\s+points?\b)",
    re.IGNORECASE,
)

CURRENCY_RE = re.compile(
    r"(?<![A-Za-z0-9])([$£€¥])\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*"
    r"(trillion|billion|million|thousand|tn|bn|mn|t|b|m|k)?(?![A-Za-z0-9])",
    re.IGNORECASE,
)

# Plain numbers in input texts (so e.g. "3,500" or "82.82" in inputs matches "$3,500" or "$82.82")
PLAIN_NUM_RE = re.compile(
    r"(?<![A-Za-z0-9])([+-]?\d+(?:,\d{3})*(?:\.\d+)?)\s*"
    r"(trillion|billion|million|thousand|tn|bn|mn|t|b|m|k)?(?![A-Za-z0-9])",
    re.IGNORECASE,
)

SCALE_MAP = {
    "": 1.0,
    "k": 1e3,
    "thousand": 1e3,
    "m": 1e6,
    "mn": 1e6,
    "million": 1e6,
    "b": 1e9,
    "bn": 1e9,
    "billion": 1e9,
    "t": 1e12,
    "tn": 1e12,
    "trillion": 1e12,
}


def _to_float(num_str: str) -> float | None:
    try:
        return float(num_str.replace(",", ""))
    except ValueError:
        return None


def _scale_factor(unit: str | None) -> float:
    return SCALE_MAP.get((unit or "").strip().lower(), 1.0)


def _add_value_variants(bucket: set[float], val: float) -> None:
    """Add exact value and standard rounded forms (0..4 dp), signed and absolute."""
    for v in (val, abs(val)):
        bucket.add(v)
        for dp in (0, 1, 2, 3, 4):
            bucket.add(round(v, dp))


def _collect_strings(obj: Any, out: list[str]) -> None:
    if obj is None:
        return
    if isinstance(obj, str):
        if obj.strip():
            out.append(obj)
    elif isinstance(obj, dict):
        for v in obj.values():
            _collect_strings(v, out)
    elif isinstance(obj, (list, tuple)):
        for item in obj:
            _collect_strings(item, out)


def _extract_input_pools(
    market_data: list[dict[str, Any]],
    supplied_articles: list[dict[str, Any]],
    heat_game: dict[str, Any] | None = None,
    extra_numbers: list[float] | None = None,
    stock_quote: dict[str, Any] | None = None,
) -> tuple[set[float], set[float]]:
    """Build (allowed_percents, allowed_prices) from all ground-truth inputs."""
    allowed_percents: set[float] = set()
    allowed_prices: set[float] = set()

    # 1. Computed market data (+ optional verified featured stock quote)
    quote_rows = list(market_data or [])
    if isinstance(stock_quote, dict):
        quote_rows.append(stock_quote)
    for row in quote_rows:
        for key in ("open_price", "close_price", "latest_price", "abs_change"):
            val = row.get(key)
            if isinstance(val, (int, float)):
                _add_value_variants(allowed_prices, float(val))
        pct = row.get("change_pct")
        if isinstance(pct, (int, float)):
            _add_value_variants(allowed_percents, float(pct))
        dr = row.get("daily_range")
        if isinstance(dr, list):
            for x in dr:
                if isinstance(x, (int, float)):
                    _add_value_variants(allowed_prices, float(x))
        ep = row.get("etf_proxy")
        if isinstance(ep, dict):
            for key in ("open_price", "close_price"):
                val = ep.get(key)
                if isinstance(val, (int, float)):
                    _add_value_variants(allowed_prices, float(val))
            ep_pct = ep.get("change_pct")
            if isinstance(ep_pct, (int, float)):
                _add_value_variants(allowed_percents, float(ep_pct))

    if extra_numbers:
        for num in extra_numbers:
            _add_value_variants(allowed_percents, float(num))

    # 2. Supplied article texts (title, snippet, full_text) + HEAT_GAME_YESTERDAY
    input_texts: list[str] = []
    for art in supplied_articles or []:
        for key in ("title", "snippet", "full_text"):
            txt = art.get(key)
            if isinstance(txt, str) and txt.strip():
                input_texts.append(txt)

    if heat_game:
        _collect_strings(heat_game, input_texts)
        # Also collect raw numeric values in heat_game
        def _walk_nums(o: Any) -> None:
            if isinstance(o, bool):
                return
            if isinstance(o, (int, float)):
                _add_value_variants(allowed_prices, float(o))
                _add_value_variants(allowed_percents, float(o))
            elif isinstance(o, dict):
                for v in o.values():
                    _walk_nums(v)
            elif isinstance(o, (list, tuple)):
                for x in o:
                    _walk_nums(x)
        _walk_nums(heat_game)

    for txt in input_texts:
        for m in PERCENT_RE.finditer(txt):
            val = _to_float(m.group(1))
            if val is not None:
                _add_value_variants(allowed_percents, val)
        for m in CURRENCY_RE.finditer(txt):
            base = _to_float(m.group(2))
            if base is not None:
                scale = _scale_factor(m.group(3))
                _add_value_variants(allowed_prices, base * scale)
                _add_value_variants(allowed_prices, base)
        for m in PLAIN_NUM_RE.finditer(txt):
            base = _to_float(m.group(1))
            if base is not None:
                scale = _scale_factor(m.group(2))
                _add_value_variants(allowed_prices, base * scale)
                _add_value_variants(allowed_prices, base)

    return allowed_percents, allowed_prices


def _matches_pool(value: float, pool: set[float], tol_abs: float = 0.015, tol_rel: float = 1e-3) -> bool:
    """True if value (or abs(value)) matches a ground-truth number within tight rounding tolerance."""
    for target in (value, abs(value)):
        if target in pool:
            return True
        for cand in pool:
            if abs(target - cand) <= max(tol_abs, abs(cand) * tol_rel):
                return True
    return False


def _context_snippet(text: str, start: int, end: int, radius: int = 45) -> str:
    lo = max(0, start - radius)
    hi = min(len(text), end + radius)
    return text[lo:hi].replace("\n", " ").strip()


def check_digest(
    digest_sections: list[tuple[str, str]],
    market_data: list[dict[str, Any]],
    supplied_articles: list[dict[str, Any]],
    heat_game: dict[str, Any] | None = None,
    extra_numbers: list[float] | None = None,
    stock_quote: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Check every percentage and price in `digest_sections` against ground-truth inputs.

    `digest_sections` is a list of (section_label, text_block) pairs.
    """
    allowed_percents, allowed_prices = _extract_input_pools(
        market_data=market_data,
        supplied_articles=supplied_articles,
        heat_game=heat_game,
        extra_numbers=extra_numbers,
        stock_quote=stock_quote,
    )

    checked = 0
    flagged: list[dict[str, Any]] = []

    for section_label, text in digest_sections:
        if not text:
            continue

        # 1. Check every percentage
        for m in PERCENT_RE.finditer(text):
            val = _to_float(m.group(1))
            if val is None:
                continue
            checked += 1
            if not _matches_pool(val, allowed_percents, tol_abs=0.015, tol_rel=1e-3):
                flagged.append({
                    "section": section_label,
                    "kind": "percent",
                    "token": m.group(0).strip(),
                    "value": val,
                    "context": _context_snippet(text, m.start(), m.end()),
                })

        # 2. Check every currency/price figure
        for m in CURRENCY_RE.finditer(text):
            base = _to_float(m.group(2))
            if base is None:
                continue
            scale = _scale_factor(m.group(3))
            scaled_val = base * scale
            checked += 1
            # For scaled figures (e.g. $25 billion), require the scaled value to match
            if scale > 1.0:
                ok = _matches_pool(scaled_val, allowed_prices, tol_abs=0.015 * scale, tol_rel=5e-3)
            else:
                ok = _matches_pool(base, allowed_prices, tol_abs=0.015, tol_rel=1e-3)
            if not ok:
                flagged.append({
                    "section": section_label,
                    "kind": "price",
                    "token": m.group(0).strip(),
                    "value": scaled_val,
                    "context": _context_snippet(text, m.start(), m.end()),
                })

    return {
        "passed": len(flagged) == 0,
        "checked_count": checked,
        "flagged_count": len(flagged),
        "flagged": flagged,
    }


def extract_digest_text_sections(digest: dict[str, Any]) -> list[tuple[str, str]]:
    """Extract all model-authored text sections from a digest JSON payload."""
    sections: list[tuple[str, str]] = []
    if digest.get("indexes_cause_note"):
        sections.append(("price_changes.indexes", digest["indexes_cause_note"]))
    for c in digest.get("commodity_notes", []):
        cname = c.get("name", "commodity")
        sections.append((f"price_changes.{cname}", c.get("cause_note", "")))
        if c.get("potential_reason"):
            sections.append((f"price_changes.{cname}.potential_reason", c["potential_reason"]))
    for i, ev in enumerate(digest.get("economic_events", []), 1):
        label = f"economic_events.{i} ({ev.get('region_tag', '')})"
        sections.append((f"{label}.title", ev.get("event_title", "")))
        sections.append((f"{label}.summary", ev.get("summary", "")))
        sections.append((f"{label}.impact", ev.get("market_impact", "")))
    for i, st in enumerate(digest.get("stories", []), 1):
        label = f"story.{i} ({st.get('topic', '')})"
        sections.append((f"{label}.headline", st.get("headline", "")))
        sections.append((f"{label}.summary", st.get("summary", "")))
        sections.append((f"{label}.analysis", st.get("analysis", "")))
    sotd = digest.get("stock_of_the_day")
    if isinstance(sotd, dict):
        sections.append(("stock_of_the_day.headline", sotd.get("headline", "")))
        sections.append(("stock_of_the_day.summary", sotd.get("summary", "")))
        sections.append(("stock_of_the_day.analysis", sotd.get("analysis", "")))
    for i, mv in enumerate(digest.get("other_movers", []), 1):
        sections.append((f"other_movers.{i}", mv.get("note", "")))
    sports = digest.get("sports") or {}
    for i, sp in enumerate(sports.get("team_news") or sports.get("texans_astros") or [], 1):
        sections.append((f"sports.team_news.{i}.headline", sp.get("headline", "")))
        sections.append((f"sports.team_news.{i}.summary", sp.get("summary", "")))
        sections.append((f"sports.team_news.{i}.analysis", sp.get("analysis", "")))
    for i, ts in enumerate(sports.get("team_sales", []), 1):
        sections.append((f"sports.team_sales.{i}.headline", ts.get("headline", "")))
        sections.append((f"sports.team_sales.{i}.summary", ts.get("summary", "")))
        sections.append((f"sports.team_sales.{i}.analysis", ts.get("analysis", "")))
    if sports.get("heat_recap"):
        sections.append(("sports.heat_recap", sports["heat_recap"]))
    for i, gr in enumerate(sports.get("game_recaps") or [], 1):
        sections.append((f"sports.game_recap.{i}", gr.get("recap", "") if isinstance(gr, dict) else str(gr)))
    for i, mc in enumerate(digest.get("misc_items") or [], 1):
        sections.append((f"misc.{i}.headline", mc.get("headline", "")))
        sections.append((f"misc.{i}.summary", mc.get("summary", "")))
        if mc.get("takeaway"):
            sections.append((f"misc.{i}.takeaway", mc.get("takeaway", "")))
    return sections


def main() -> None:
    parser = argparse.ArgumentParser(description="Run strict numeric fact check on a digest JSON file")
    parser.add_argument("--digest", type=str, default=str(PROJECT_ROOT / "data" / "digest.json"))
    args = parser.parse_args()

    digest_path = Path(args.digest)
    if not digest_path.is_file():
        print(f"Digest file not found: {digest_path}", file=sys.stderr)
        sys.exit(1)

    with open(digest_path, "r", encoding="utf-8") as f:
        payload = json.load(f)

    sections = extract_digest_text_sections(payload["digest"])
    report = check_digest(
        digest_sections=sections,
        market_data=payload.get("market_data", []),
        supplied_articles=payload.get("supplied_articles", []),
        heat_game=payload.get("heat_game_yesterday"),
        extra_numbers=payload.get("extra_allowed_numbers", []),
        stock_quote=payload.get("stock_quote"),
    )
    print(f"Fact check passed : {report['passed']}")
    print(f"Figures checked   : {report['checked_count']}")
    print(f"Flagged figures   : {report['flagged_count']}")
    for fl in report["flagged"]:
        print(f"  [FLAG] ({fl['section']}) {fl['kind']} {fl['token']!r} -> ...{fl['context']}...")

    sys.exit(0 if report["passed"] else 1)


if __name__ == "__main__":
    main()
