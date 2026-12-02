"""Stage 5 – Miami Heat (or configured NBA team) prior-day game recap via ESPN public API.

Reads `sports_data` from config/feeds.yaml (never hardcodes team ID or league).
Checks whether the configured team played a completed game on the previous
calendar date in America/New_York:
  - Uses ESPN's scoreboard endpoint (indexed by ET game date, so games ending
    after midnight ET remain under their ET tipoff date).
  - Ignores postponed, canceled, and incomplete games.
  - Fetches box-score top performers and recap text from ESPN's summary endpoint.
  - Fetches the next scheduled game from ESPN's team schedule endpoint.
  - Writes data/heat_game_yesterday.json ONLY when a completed game exists;
    otherwise removes any stale file and produces nothing.

Usage:
    python scripts/heat_recap.py
    python scripts/heat_recap.py --date 2026-11-23 --dry-run
"""

import argparse
import json
import re
import sys
from datetime import datetime, timedelta
from html import unescape
from pathlib import Path
from typing import Any

import pytz
import requests
import yaml
from dateutil import parser as dateparser

PROJECT_ROOT = Path(__file__).resolve().parents[1]
CONFIG_PATH = PROJECT_ROOT / "config" / "feeds.yaml"
OUT_PATH = PROJECT_ROOT / "data" / "heat_game_yesterday.json"
NY_TZ = pytz.timezone("America/New_York")

ESPN_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json",
}

SCOREBOARD_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/{league}/scoreboard"
SUMMARY_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/{league}/summary"
SCHEDULE_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/{league}/teams/{team_id}/schedule"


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
    resp = requests.get(url, params=params, headers=ESPN_HEADERS, timeout=20)
    resp.raise_for_status()
    return resp.json()


def _extract_top_performers(boxscore: dict[str, Any], team_id: str, limit: int = 3) -> list[dict[str, Any]]:
    """Extract top `limit` performers by PTS from ESPN summary boxscore for `team_id`."""
    for team_block in boxscore.get("players", []):
        tid = str(team_block.get("team", {}).get("id", ""))
        if tid != str(team_id):
            continue
        stats_groups = team_block.get("statistics", [])
        if not stats_groups:
            return []
        grp = stats_groups[0]
        labels = [lbl.upper() for lbl in grp.get("labels", [])]
        idx_map = {lbl: i for i, lbl in enumerate(labels)}

        def _val(arr: list[str], key: str, default: str = "0") -> str:
            i = idx_map.get(key)
            if i is None or i >= len(arr):
                return default
            return arr[i]

        players = []
        for row in grp.get("athletes", []):
            if row.get("didNotPlay"):
                continue
            stats = row.get("stats", [])
            if not stats:
                continue
            try:
                pts = int(_val(stats, "PTS", "0"))
            except ValueError:
                pts = 0
            try:
                reb = int(_val(stats, "REB", "0"))
            except ValueError:
                reb = 0
            try:
                ast = int(_val(stats, "AST", "0"))
            except ValueError:
                ast = 0
            try:
                stl = int(_val(stats, "STL", "0"))
            except ValueError:
                stl = 0
            try:
                blk = int(_val(stats, "BLK", "0"))
            except ValueError:
                blk = 0

            players.append({
                "name": row.get("athlete", {}).get("displayName", ""),
                "pts": pts,
                "reb": reb,
                "ast": ast,
                "stl": stl,
                "blk": blk,
                "fg": _val(stats, "FG", ""),
                "three_pt": _val(stats, "3PT", ""),
            })

        players.sort(key=lambda p: (p["pts"], p["reb"] + p["ast"]), reverse=True)
        return players[:limit]
    return []


def _find_next_game(league: str, team_id: str, after_dt_et: datetime) -> dict[str, Any] | None:
    """Return the next scheduled game after `after_dt_et` from ESPN team schedule."""
    try:
        sched = _get_json(SCHEDULE_URL.format(league=league, team_id=team_id))
    except Exception:
        return None

    upcoming: list[tuple[datetime, dict[str, Any]]] = []
    for ev in sched.get("events", []):
        dt_et = _parse_et_iso(ev.get("date", ""))
        if not dt_et or dt_et <= after_dt_et:
            continue
        comp = (ev.get("competitions") or [{}])[0]
        st_type = comp.get("status", {}).get("type", {})
        if st_type.get("name") in ("STATUS_POSTPONED", "STATUS_CANCELED"):
            continue
        opp_name = ""
        home_away = ""
        for c in comp.get("competitors", []):
            cid = str(c.get("team", {}).get("id", ""))
            if cid == str(team_id):
                home_away = c.get("homeAway", "")
            else:
                opp_name = c.get("team", {}).get("displayName", "")
        upcoming.append((dt_et, {
            "event_id": str(ev.get("id", "")),
            "date_et": dt_et.strftime("%A, %b %d, %Y %I:%M %p ET"),
            "opponent": opp_name,
            "home_away": home_away,
            "matchup": ev.get("shortName", ""),
        }))

    if not upcoming:
        return None
    upcoming.sort(key=lambda x: x[0])
    return upcoming[0][1]


def fetch_team_prior_day_recap(
    team_name: str,
    league: str,
    team_id: int | str,
    ref_date_et,
) -> tuple[dict[str, Any] | None, str]:
    """Check ESPN scoreboard for `ref_date_et - 1 day` in ET and build recap dict if completed."""
    target_date = ref_date_et - timedelta(days=1)
    date_param = target_date.strftime("%Y%m%d")
    sb = _get_json(SCOREBOARD_URL.format(league=league), params={"dates": date_param})

    matched_event = None
    for ev in sb.get("events", []):
        comp = (ev.get("competitions") or [{}])[0]
        competitors = comp.get("competitors", [])
        team_ids = {str(c.get("team", {}).get("id", "")) for c in competitors}
        if str(team_id) not in team_ids:
            continue
        # Verify tipoff calendar date in ET matches target_date
        tip_et = _parse_et_iso(ev.get("date", ""))
        if tip_et and tip_et.date() != target_date:
            continue
        matched_event = ev
        break

    if matched_event is None:
        return None, f"No {team_name} game on {target_date.isoformat()} (ET)."

    comp = (matched_event.get("competitions") or [{}])[0]
    st_type = comp.get("status", {}).get("type", {})
    status_name = st_type.get("name", "")
    completed = bool(st_type.get("completed"))

    if status_name in ("STATUS_POSTPONED", "STATUS_CANCELED"):
        return None, f"{team_name} game on {target_date.isoformat()} was {st_type.get('description', status_name)}."
    if not completed:
        return None, f"{team_name} game on {target_date.isoformat()} is not completed yet ({st_type.get('shortDetail', status_name)})."

    event_id = str(matched_event.get("id", ""))
    game_tip_et = _parse_et_iso(matched_event.get("date", "")) or NY_TZ.localize(
        datetime.combine(target_date, datetime.min.time())
    )

    summary = _get_json(SUMMARY_URL.format(league=league), params={"event": event_id})
    hdr_comp = (summary.get("header", {}).get("competitions") or [comp])[0]

    team_comp = None
    opp_comp = None
    for c in hdr_comp.get("competitors", []):
        if str(c.get("team", {}).get("id", "")) == str(team_id):
            team_comp = c
        else:
            opp_comp = c

    if not team_comp or not opp_comp:
        return None, f"Could not parse competitors for event {event_id}."

    def _overall_record(c: dict[str, Any]) -> str:
        for rec in c.get("record", []) or c.get("records", []) or []:
            if rec.get("type") == "total" or rec.get("name") == "overall":
                return rec.get("summary") or rec.get("displayValue") or ""
        return ""

    t_name = team_comp.get("team", {}).get("displayName", team_name)
    o_name = opp_comp.get("team", {}).get("displayName", "")
    o_id = str(opp_comp.get("team", {}).get("id", ""))
    t_score = int(team_comp.get("score", 0))
    o_score = int(opp_comp.get("score", 0))
    won = bool(team_comp.get("winner", t_score > o_score))

    t_lines = [ls.get("displayValue", "") for ls in team_comp.get("linescores", [])]
    o_lines = [ls.get("displayValue", "") for ls in opp_comp.get("linescores", [])]

    boxscore = summary.get("boxscore", {})
    team_top = _extract_top_performers(boxscore, str(team_id), limit=3)
    opp_top = _extract_top_performers(boxscore, o_id, limit=2)

    art = summary.get("article") or {}
    recap_headline = (art.get("headline") or "").strip() if isinstance(art, dict) else ""
    recap_body = _strip_html(art.get("story") or art.get("description") or "") if isinstance(art, dict) else ""
    recap_excerpt = recap_body[:1200]

    next_game = _find_next_game(league, str(team_id), after_dt_et=game_tip_et)

    recap = {
        "event_id": event_id,
        "game_date_et": target_date.isoformat(),
        "tipoff_et": game_tip_et.isoformat(),
        "status": st_type.get("shortDetail", "Final"),
        "team": t_name,
        "opponent": o_name,
        "home_away": team_comp.get("homeAway", ""),
        "result": "W" if won else "L",
        "final_score": f"{t_name} {t_score}, {o_name} {o_score}",
        "team_score": t_score,
        "opponent_score": o_score,
        "team_record": _overall_record(team_comp),
        "opponent_record": _overall_record(opp_comp),
        "quarter_scores": {
            t_name: t_lines,
            o_name: o_lines,
        },
        "top_performers": {
            t_name: team_top,
            o_name: opp_top,
        },
        "recap_headline": recap_headline,
        "recap_text": recap_excerpt,
        "next_game": next_game,
    }
    return recap, f"Completed game found: {recap['final_score']} ({recap['status']})"


def main() -> None:
    parser = argparse.ArgumentParser(description="Stage 5 ESPN prior-day game recap")
    parser.add_argument(
        "--date",
        type=str,
        default=None,
        help="Reference digest date YYYY-MM-DD in ET (checks prior calendar day; default: today ET)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print result without modifying data/heat_game_yesterday.json",
    )
    args = parser.parse_args()

    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        cfg = yaml.safe_load(f)

    sports_cfg = cfg.get("sports_data", {})
    recap_targets = sports_cfg.get("game_recaps", [])
    if not recap_targets:
        print("No game_recaps configured in config/feeds.yaml.")
        return

    ref_date = (
        datetime.strptime(args.date, "%Y-%m-%d").date()
        if args.date
        else datetime.now(NY_TZ).date()
    )
    target = recap_targets[0]
    team_name = target["team"]
    league = target.get("league", "nba")
    team_id = target["espn_team_id"]

    print(f"Reference digest date (ET): {ref_date.isoformat()} -> checking prior day {(ref_date - timedelta(days=1)).isoformat()}")
    print(f"Configured team           : {team_name} (league={league}, espn_team_id={team_id})")

    recap, status_msg = fetch_team_prior_day_recap(team_name, league, team_id, ref_date)
    print(f"Result                    : {status_msg}")

    if recap is None:
        if not args.dry_run and OUT_PATH.is_file():
            OUT_PATH.unlink()
            print(f"Removed stale {OUT_PATH}")
        return

    print(f"  Score    : {recap['final_score']}  |  {recap['team']} record: {recap['team_record']} ({recap['opponent']}: {recap['opponent_record']})")
    print(f"  Quarters : {recap['quarter_scores']}")
    print(f"  Top {recap['team']} performers:")
    for p in recap["top_performers"][recap["team"]]:
        print(f"    - {p['name']}: {p['pts']} pts, {p['reb']} reb, {p['ast']} ast (FG {p['fg']}, 3PT {p['three_pt']})")
    if recap["recap_headline"]:
        print(f"  Headline : {recap['recap_headline']}")
    if recap["next_game"]:
        ng = recap["next_game"]
        print(f"  Next game: {ng['matchup']} ({ng['date_et']})")

    if args.dry_run:
        print("\n--dry-run set; skipped writing heat_game_yesterday.json")
    else:
        OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
        with open(OUT_PATH, "w", encoding="utf-8") as f:
            json.dump(recap, f, indent=2)
        print(f"\nWrote {OUT_PATH}")


if __name__ == "__main__":
    main()
