"""Multi-user profile loader for the personalized newsletter engine.

Supports:
  - Loading active subscribers from Postgres (via db_store) or local_db.json (--from-db)
  - Loading a single profile JSON file (--profile)
  - Loading a directory of profile JSON files (--profiles-dir)
  - Backwards compatibility with newsletterv1's profile.json format
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from db_store import compute_preference_hash_from_profile, load_subscribers_from_db

ENGINE_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_PROFILE_PATH = ENGINE_ROOT / "config" / "profile.json"

DEFAULT_INDEXES = ["sp500", "dow", "nasdaq"]
DEFAULT_COMMODITIES = ["wti", "brent", "natgas", "gold", "silver"]
DEFAULT_SECTIONS = [
    "market_snapshot",
    "price_changes",
    "economic_events",
    "stories",
    "stock_of_the_day",
    "sports",
    "misc",
]


@dataclass(frozen=True)
class UserProfile:
    user_id: str
    name: str
    email: str
    timezone: str
    newsletter_title: str
    manage_token: str | None
    topics: list[dict[str, Any]]
    geography: dict[str, float]
    ignore: list[str]
    allow_exceptions: list[str]
    format_cfg: dict[str, Any]
    economic_events: dict[str, Any]
    stock_of_the_day: dict[str, Any]
    price_change: dict[str, Any]
    markets_cfg: dict[str, Any]
    sports: dict[str, Any]
    misc_topics: list[dict[str, Any]]
    delivery: dict[str, Any]
    raw: dict[str, Any]
    source_path: Path | None = None

    @property
    def enabled_sections(self) -> list[str]:
        secs = self.format_cfg.get("sections")
        if isinstance(secs, list) and secs:
            return [str(s) for s in secs]
        return list(DEFAULT_SECTIONS)

    @property
    def max_stories(self) -> int:
        return int(self.format_cfg.get("stories", {}).get("max", 5))

    @property
    def max_economic_events(self) -> int:
        return int(self.economic_events.get("max", 4))

    @property
    def economic_events_min_score(self) -> int:
        return int(self.economic_events.get("min_score", 7))

    @property
    def stock_of_the_day_min_score(self) -> int:
        return int(self.stock_of_the_day.get("min_score", 7))

    @property
    def other_movers_max(self) -> int:
        return int(self.stock_of_the_day.get("other_movers_max", 3))

    @property
    def target_read_minutes(self) -> int:
        return int(self.format_cfg.get("target_read_minutes", 5))

    @property
    def small_move_threshold_pct(self) -> float:
        return float(
            self.price_change.get("cause_note", {}).get("small_move_threshold_pct", 0.3)
        )

    @property
    def delivery_time_et(self) -> str:
        return str(self.delivery.get("time_et") or "10:30")

    @property
    def delivery_time_local(self) -> str:
        raw = str(self.delivery.get("time_local") or self.delivery.get("time_et") or "08:00").strip()
        if ":" in raw:
            hh, mm = raw.split(":", 1)
            return f"{int(hh):02d}:{int(mm):02d}"
        return "08:00"

    @property
    def preference_hash(self) -> str:
        existing = str(self.raw.get("_preference_hash") or "").strip()
        if existing:
            return existing
        return compute_preference_hash_from_profile(self.raw)

    @property
    def weekdays_only(self) -> bool:
        return bool(self.delivery.get("weekdays_only", True))

    @property
    def selected_indexes(self) -> list[str]:
        idxs = self.markets_cfg.get("indexes")
        if isinstance(idxs, list):
            return [str(x) for x in idxs]
        return list(DEFAULT_INDEXES)

    @property
    def selected_commodities(self) -> list[str]:
        comms = self.markets_cfg.get("commodities")
        if isinstance(comms, list):
            return [str(x) for x in comms]
        # Backwards compat with v1 profile.json
        if self.price_change.get("cause_note", {}).get("applies_to"):
            return list(DEFAULT_COMMODITIES)
        return []

    @property
    def sports_teams(self) -> list[str]:
        teams = self.sports.get("teams")
        if isinstance(teams, list):
            return [str(t).strip() for t in teams if str(t).strip()]
        # Backwards compat with v1 profile.json (Texans/Astros/Heat)
        legacy: list[str] = []
        if "texans_astros" in self.sports:
            legacy.extend(["Houston Texans", "Houston Astros"])
        if "heat_recap" in self.sports:
            legacy.append("Miami Heat")
        return legacy

    @property
    def include_game_recaps(self) -> bool:
        if "include_game_recaps" in self.sports:
            return bool(self.sports["include_game_recaps"])
        return bool(self.sports.get("heat_recap") or self.sports.get("teams"))

    @property
    def include_team_sales(self) -> bool:
        if "include_team_sales" in self.sports:
            return bool(self.sports["include_team_sales"])
        return bool(self.sports.get("team_sales"))

    @property
    def sports_min_score(self) -> int:
        if "min_score" in self.sports:
            return int(self.sports["min_score"])
        return int(self.sports.get("texans_astros", {}).get("min_score", 8))


def profile_from_dict(
    data: dict[str, Any],
    *,
    user_id: str,
    manage_token: str | None = None,
    newsletter_title: str | None = None,
    source_path: Path | None = None,
) -> UserProfile:
    u = data.get("user", {})
    name = (u.get("name") or "Reader").strip()
    email = (u.get("email") or "").strip().lower()
    if not email:
        raise ValueError(f"user.email missing for profile {user_id}")

    topics = list(data.get("topics", []))
    if not topics:
        topics = [
            {
                "name": "Markets",
                "weight": 1.0,
                "focus": ["US & global markets, Fed, rates, earnings, macro data"],
            }
        ]

    # Normalize weights cleanly
    total_w = sum(max(0.0, float(t.get("weight", 0.0))) for t in topics)
    norm_topics = []
    for t in topics:
        w = max(0.0, float(t.get("weight", 0.0)))
        norm_w = round(w / total_w, 4) if total_w > 0 else round(1.0 / len(topics), 4)
        norm_topics.append({
            "name": str(t.get("name", "General")).strip(),
            "weight": norm_w,
            "focus": list(t.get("focus", [])),
            "search_terms": list(t.get("search_terms", [])),
        })

    # Normalize misc topics
    raw_misc = data.get("misc_topics") or []
    misc_list: list[dict[str, Any]] = []
    for m in raw_misc:
        if isinstance(m, str) and m.strip():
            misc_list.append({"name": m.strip(), "focus": [], "search_terms": []})
        elif isinstance(m, dict) and str(m.get("name", "")).strip():
            misc_list.append({
                "name": str(m["name"]).strip(),
                "focus": list(m.get("focus", [])),
                "search_terms": list(m.get("search_terms", [])),
            })

    title = (
        newsletter_title
        or data.get("newsletter_title")
        or f"{name}'s Daily Briefing"
    ).strip()

    return UserProfile(
        user_id=user_id,
        name=name,
        email=email,
        timezone=u.get("timezone", "America/New_York"),
        newsletter_title=title,
        manage_token=manage_token,
        topics=norm_topics,
        geography=dict(data.get("geography", {"us": 0.7, "global": 0.3})),
        ignore=list(data.get("ignore", [])),
        allow_exceptions=list(data.get("allow_exceptions", [])),
        format_cfg=dict(data.get("format", {})),
        economic_events=dict(data.get("economic_events", {})),
        stock_of_the_day=dict(data.get("stock_of_the_day", {})),
        price_change=dict(data.get("price_change", {})),
        markets_cfg=dict(data.get("markets", {})),
        sports=dict(data.get("sports", {})),
        misc_topics=misc_list,
        delivery=dict(data.get("delivery", {"time_et": "10:30", "weekdays_only": True})),
        raw=data,
        source_path=source_path,
    )


def load_user(profile_path: Path | str = DEFAULT_PROFILE_PATH) -> UserProfile:
    path = Path(profile_path)
    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)
    return profile_from_dict(data, user_id=path.stem, source_path=path)


def load_users(
    profile_path: Path | str | None = None,
    profiles_dir: Path | str | None = None,
    from_db: bool = False,
    user_id: str | None = None,
) -> list[UserProfile]:
    """Load users from Postgres/local_db (--from-db), a single file, or a directory."""
    if from_db or user_id:
        rows = load_subscribers_from_db(user_id=user_id)
        out: list[UserProfile] = []
        for row in rows:
            pjson = row.get("profile_json")
            if isinstance(pjson, str):
                pjson = json.loads(pjson)
            if not isinstance(pjson, dict):
                continue
            # Ensure email/name/timezone/delivery from DB row are authoritative
            pjson = dict(pjson)
            u_block = dict(pjson.get("user") or {})
            u_block["email"] = row.get("email") or u_block.get("email")
            u_block["name"] = row.get("name") or u_block.get("name") or "Reader"
            if row.get("timezone"):
                u_block["timezone"] = row["timezone"]
            pjson["user"] = u_block
            d_block = dict(pjson.get("delivery") or {})
            if row.get("delivery_time_local"):
                d_block["time_local"] = row["delivery_time_local"]
            if row.get("weekdays_only") is not None:
                d_block["weekdays_only"] = bool(row["weekdays_only"])
            pjson["delivery"] = d_block
            if row.get("preference_hash"):
                pjson["_preference_hash"] = row["preference_hash"]
            out.append(
                profile_from_dict(
                    pjson,
                    user_id=str(row["id"]),
                    manage_token=row.get("manage_token"),
                    newsletter_title=row.get("newsletter_title"),
                )
            )
        return out

    if profile_path is not None:
        return [load_user(profile_path)]
    if profiles_dir is not None:
        pdir = Path(profiles_dir)
        files = sorted(pdir.glob("*.json"))
        if files:
            return [load_user(p) for p in files]
    return [load_user(DEFAULT_PROFILE_PATH)]
