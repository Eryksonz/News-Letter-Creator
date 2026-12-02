"""Generalized prior-day sports game recaps via ESPN public API (NBA, NFL, MLB, NHL).

Reads targets from engine/data/runtime_manifest.json (sports_recaps), falling back to
config/feeds.yaml. Writes engine/data/sports_recaps.json keyed by team name.
"""

from __future__ import annotations

import argparse
import json
import re
from datetime import datetime, timedelta
from html import unescape
from pathlib import Path
from typing import Any

import pytz
import requests
import yaml
from dateutil import parser as dateparser

ENGINE_ROOT = Path(__file__).resolve().parents[1]
CONFIG_PATH = ENGINE_ROOT / "config" / "feeds.yaml"
MANIFEST_PATH = ENGINE_ROOT / "data" / "runtime_manifest.json"
OUT_PATH = ENGINE_ROOT / "data" / "sports_recaps.json"
NY_TZ = pytz.timezone("America/New_York")

ESPN_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json",
}

SPORT_MAP = {
    "nba": "basketball",
    "nfl": "football",
    "mlb": "baseball",
    "nhl": "hockey",
}


def _strip_html(raw: str) -> str:
    txt = re.sub(r"<[^>]+>", " ", raw or "")
    txt = unescape(txt)
    return re.sub(r"\s+", " ", txt).strip()


def _parse_et_iso(iso_str: str) -> datetime | None:
    if not iso_str:
        return None
    try:
        dt = dateparser.parse(iso_str)
        if dt.tzinfo is None:
            dt = pytz.UTC.localize(dt)
        return dt.astimezone(NY_TZ)
    except Exception:
        return None


def _get_json(url: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    resp = requests.get(url, params=params, headers=ESPN_HEADERS, timeout=15)
    resp.raise_for_status()
    return resp.json()


def _extract_top_performers(boxscore: dict[str, Any], team_id: str, limit: int = 3) -> list[dict[str, Any]]:
    for team_block in boxscore.get("players", []):
        tid = str(team_block.get("team", {}).get("id", ""))
        if tid != str(team_id):
            continue
        stats_groups = team_block.get("statistics", [])
        if not stats_groups:
            return []
        grp = stats_groups[0]
        labels = [lbl.upper() for lbl in grp.get("labels", [])]
        players = []
        for row in grp.get("athletes", []):
            if row.get("didNotPlay"):
                continue
            stats = row.get("stats", [])
            if not stats:
                continue
            stat_dict = {labels[i]: stats[i] for i in range(min(len(labels), len(stats)))}
            name = row.get("athlete", {}).get("displayName", "Player")
            # Build compact stat summary
            key_stats = [
                f"{stat_dict[k]} {k}"
                for k in ("PTS", "REB", "AST", "YDS", "TD", "G", "A", "H", "HR", "RBI", "SO")
                if k in stat_dict and stat_dict[k] not in ("0", "", "--")
            ]
            if key_stats:
                players.append({"name": name, "line": ", ".join(key_stats[:4])})
        return players[:limit]
    return []


def fetch_team_recap(target: dict[str, Any], target_date) -> dict[str, Any] | None:
    team_name = target.get("name") or target.get("team") or ""
    league = str(target.get("league", "nba")).lower()
    sport = str(target.get("sport") or SPORT_MAP.get(league, "basketball")).lower()
    team_id = str(target.get("espn_team_id") or "")
    if not team_id:
        return None

    ymd = target_date.strftime("%Y%m%d")
    sb_url = f"https://site.api.espn.com/apis/site/v2/sports/{sport}/{league}/scoreboard"
    try:
        sb = _get_json(sb_url, params={"dates": ymd})
    except Exception:
        return None

    matched_event = None
    for ev in sb.get("events", []):
        comps = ev.get("competitions", [])
        if not comps:
            continue
        comp = comps[0]
        status_type = comp.get("status", {}).get("type", {})
        if not status_type.get("completed"):
            continue
        competitors = comp.get("competitors", [])
        if any(str(c.get("team", {}).get("id", "")) == team_id for c in competitors):
            matched_event = (ev, comp)
            break

    if not matched_event:
        return None

    ev, comp = matched_event
    competitors = comp.get("competitors", [])
    team_c = next((c for c in competitors if str(c.get("team", {}).get("id", "")) == team_id), None)
    opp_c = next((c for c in competitors if str(c.get("team", {}).get("id", "")) != team_id), None)
    if not team_c or not opp_c:
        return None

    event_id = str(ev.get("id", ""))
    summary_url = f"https://site.api.espn.com/apis/site/v2/sports/{sport}/{league}/summary"
    top_performers = []
    recap_headline = ""
    recap_text = ""
    try:
        summ = _get_json(summary_url, params={"event": event_id})
        top_performers = _extract_top_performers(summ.get("boxscore", {}), team_id)
        art = summ.get("article") or {}
        recap_headline = _strip_html(art.get("headline", ""))
        recap_text = _strip_html(art.get("story", ""))[:1200]
    except Exception:
        pass

    team_score = team_c.get("score", "")
    opp_score = opp_c.get("score", "")
    opp_name = opp_c.get("team", {}).get("displayName", "Opponent")
    records = team_c.get("records") or []
    team_record = records[0].get("summary", "") if records else ""
    won = bool(team_c.get("winner"))

    return {
        "team": team_name or team_c.get("team", {}).get("displayName", ""),
        "league": league.upper(),
        "date": target_date.isoformat(),
        "result": "W" if won else "L",
        "score": f"{team_name} {team_score}, {opp_name} {opp_score}",
        "team_score": team_score,
        "opponent": opp_name,
        "opponent_score": opp_score,
        "team_record": team_record,
        "top_performers": top_performers,
        "recap_headline": recap_headline,
        "recap_text": recap_text,
    }


def _load_targets() -> list[dict[str, Any]]:
    if MANIFEST_PATH.is_file():
        manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        return list(manifest.get("sports_recaps", []))
    if CONFIG_PATH.is_file():
        cfg = yaml.safe_load(CONFIG_PATH.read_text(encoding="utf-8")) or {}
        return list(cfg.get("sports_data", {}).get("game_recaps", []))
    return []


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch prior-day ESPN game recaps for configured teams")
    parser.add_argument("--date", type=str, default=None, help="Target date YYYY-MM-DD (default: yesterday ET)")
    args = parser.parse_args()

    if args.date:
        target_date = datetime.strptime(args.date, "%Y-%m-%d").date()
    else:
        target_date = (datetime.now(NY_TZ) - timedelta(days=1)).date()

    targets = _load_targets()
    print(f"Checking ESPN prior-day recaps for {len(targets)} team(s) on {target_date.isoformat()}...")
    results: dict[str, dict[str, Any]] = {}
    for tgt in targets:
        recap = fetch_team_recap(tgt, target_date)
        tname = tgt.get("name") or tgt.get("team") or ""
        if recap:
            results[tname] = recap
            print(f"  [GAME] {recap['score']} ({recap['result']}, {recap['team_record']})")
        else:
            print(f"  [NO GAME] {tname}")

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(f"Wrote {len(results)} game recap(s) to {OUT_PATH}")


if __name__ == "__main__":
    main()
