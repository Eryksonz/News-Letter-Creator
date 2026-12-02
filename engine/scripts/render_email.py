"""Stage 4 – Clean, mobile-friendly Gmail HTML email renderer (Light + Dark Mode).

Preserves newsletterv1's editorial blue / white / slate-gray design while dynamically
adapting newsletter title, tracked indexes/commodities, optional sections, any sports
teams/recaps, misc/culture corner, and subscriber manage/unsubscribe links.
"""

from __future__ import annotations

import base64
from html import escape
from pathlib import Path
from typing import Any
from urllib.parse import quote

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SPARK_DIR = PROJECT_ROOT / "data" / "sparklines"

NAVY = "#1e3a8a"
BLUE = "#2563eb"
SLATE_900 = "#0f172a"
SLATE_800 = "#1e293b"
SLATE_700 = "#334155"
SLATE_500 = "#64748b"
SLATE_300 = "#cbd5e1"
SLATE_200 = "#e2e8f0"
SLATE_50 = "#f8fafc"
BG_PAGE = "#f1f5f9"
WHITE = "#ffffff"


def sparkline_filename(ticker: str) -> str:
    return ticker.replace("=", "").replace("^", "") + ".png"


def sparkline_cid(ticker: str) -> str:
    return "sparkline_" + ticker.replace("=", "").replace("^", "")


def stock_chart_filename(ticker: str) -> str:
    safe = ticker.strip().upper().replace("=", "").replace("^", "").replace("/", "")
    return f"stock_{safe}.png"


def stock_chart_cid(ticker: str) -> str:
    safe = ticker.strip().upper().replace("=", "").replace("^", "").replace("/", "")
    return f"stock_chart_{safe}"


def _img_src_from_file(fpath: Path, cid: str, embed_mode: str) -> str | None:
    if not fpath.is_file():
        return None
    if embed_mode == "cid":
        return f"cid:{cid}"
    raw = fpath.read_bytes()
    b64 = base64.b64encode(raw).decode("ascii")
    return f"data:image/png;base64,{b64}"


def _sparkline_img_src(ticker: str, embed_mode: str) -> str | None:
    return _img_src_from_file(SPARK_DIR / sparkline_filename(ticker), sparkline_cid(ticker), embed_mode)


def _stock_chart_img_src(ticker: str, chart_file: str | None, embed_mode: str) -> str | None:
    fname = chart_file or (stock_chart_filename(ticker) if ticker else "")
    if not fname:
        return None
    cid = stock_chart_cid(ticker) if ticker else Path(fname).stem
    return _img_src_from_file(SPARK_DIR / fname, cid, embed_mode)


def _fmt_level(val: float | None, group: str, ticker: str) -> str:
    if val is None:
        return "N/A"
    if ticker == "^TNX":
        return f"{val:,.2f}%"
    if group == "index":
        return f"{val:,.2f}"
    if ticker in ("NG=F", "HG=F"):
        return f"${val:,.3f}"
    return f"${val:,.2f}"


def _fmt_abs(val: float | None, group: str, ticker: str) -> str:
    if val is None:
        return "N/A"
    sign = "+" if val >= 0 else "-"
    av = abs(val)
    if ticker == "^TNX":
        return f"{sign}{av:,.2f}%"
    if group == "index":
        return f"{sign}{av:,.2f}"
    if ticker in ("NG=F", "HG=F"):
        return f"{sign}${av:,.3f}"
    return f"{sign}${av:,.2f}"


def _fmt_pct(val: float | None) -> str:
    if val is None:
        return "N/A"
    return f"{val:+.2f}%"


def _change_color(val: float | None) -> str:
    if val is None:
        return SLATE_500
    if val > 0:
        return "#16a34a"
    if val < 0:
        return "#dc2626"
    return SLATE_500


def yahoo_quote_url(ticker: str) -> str:
    return f"https://finance.yahoo.com/quote/{quote(ticker.strip(), safe='')}"


def _section_heading(title: str, top_margin: int = 26) -> str:
    return (
        f'<h2 class="sec-head" style="font-size:15px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:{NAVY};'
        f'margin:{top_margin}px 0 10px 0;padding-bottom:6px;border-bottom:2px solid {NAVY};">'
        f'{escape(title)}</h2>'
    )


def render_digest_html(
    digest: dict[str, Any],
    market_data: list[dict[str, Any]],
    date_label: str,
    user_name: str,
    newsletter_title: str = "Daily Briefing",
    target_read_minutes: int = 5,
    enabled_sections: list[str] | None = None,
    manage_url: str | None = None,
    embed_mode: str = "data_uri",
) -> str:
    """Render structured digest payload into clean editorial Light/Dark mobile-friendly HTML."""
    sec_set = set(enabled_sections or [
        "market_snapshot", "price_changes", "economic_events", "stories", "stock_of_the_day", "sports", "misc"
    ])
    mkt_by_name = {m["name"]: m for m in market_data}
    index_names = [m["name"] for m in market_data if m.get("group") == "index"]
    first_section = True

    def _top_m() -> int:
        nonlocal first_section
        if first_section:
            first_section = False
            return 0
        return 26

    # --- a. Market Snapshot table ---
    snapshot_section = ""
    if "market_snapshot" in sec_set and market_data:
        snapshot_rows_html = []
        for m in market_data:
            name = escape(m["name"])
            group = m.get("group", "")
            ticker = m.get("ticker", "")
            level_str = escape(_fmt_level(m.get("open_price"), group, ticker))
            if not m.get("data_ok"):
                note = escape(m.get("digest_note") or "change unavailable")
                change_cell = f'<span class="txt-muted" style="color:{SLATE_500};font-size:12px;">{note}</span>'
            else:
                pct = m.get("change_pct")
                abs_c = m.get("abs_change")
                color = _change_color(pct)
                change_cell = (
                    f'<span style="color:{color};font-weight:600;">{escape(_fmt_pct(pct))}</span>'
                    f' <span class="txt-muted" style="color:{SLATE_500};font-size:12px;">({escape(_fmt_abs(abs_c, group, ticker))})</span>'
                )
            name_cell = (
                f'<a class="txt-main" href="{escape(yahoo_quote_url(ticker))}" style="color:{SLATE_900};text-decoration:none;font-weight:500;">{name}</a>'
                if ticker else name
            )
            snapshot_rows_html.append(
                f'<tr>'
                f'<td class="txt-main row-bdr" style="padding:8px 4px;border-bottom:1px solid {SLATE_200};font-size:14px;color:{SLATE_900};font-weight:500;">{name_cell}</td>'
                f'<td class="txt-main row-bdr" style="padding:8px 4px;border-bottom:1px solid {SLATE_200};font-size:14px;color:{SLATE_900};text-align:right;font-variant-numeric:tabular-nums;">{level_str}</td>'
                f'<td class="row-bdr" style="padding:8px 4px;border-bottom:1px solid {SLATE_200};font-size:14px;text-align:right;font-variant-numeric:tabular-nums;">{change_cell}</td>'
                f'</tr>'
            )
        snapshot_section = (
            _section_heading("Market Snapshot", top_margin=_top_m())
            + f'<div class="txt-muted" style="font-size:12px;color:{SLATE_500};margin-bottom:10px;">Change from prior close to 9:30 ET open</div>'
            + f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">'
            + f'<thead><tr>'
            + f'<th class="txt-muted th-bdr" style="text-align:left;padding:6px 4px;border-bottom:1px solid {SLATE_300};font-size:11px;text-transform:uppercase;color:{SLATE_500};">Asset</th>'
            + f'<th class="txt-muted th-bdr" style="text-align:right;padding:6px 4px;border-bottom:1px solid {SLATE_300};font-size:11px;text-transform:uppercase;color:{SLATE_500};">9:30 ET Open</th>'
            + f'<th class="txt-muted th-bdr" style="text-align:right;padding:6px 4px;border-bottom:1px solid {SLATE_300};font-size:11px;text-transform:uppercase;color:{SLATE_500};">Close &rarr; Open</th>'
            + f'</tr></thead><tbody>{"".join(snapshot_rows_html)}</tbody></table>'
        )

    # --- b. Price Changes ---
    price_changes_section = ""
    indexes_note = escape((digest.get("indexes_cause_note") or "").strip())
    commodity_notes = digest.get("commodity_notes") or []
    if "price_changes" in sec_set and (indexes_note or commodity_notes):
        indexes_block = ""
        if indexes_note:
            idx_label = " · ".join(index_names[:5]) if index_names else "Tracked Equity Indexes"
            indexes_block = (
                f'<div class="aside-box" style="background:{SLATE_50};border-left:3px solid {NAVY};padding:10px 14px;margin-bottom:14px;">'
                f'<div class="accent-lbl" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:{NAVY};margin-bottom:4px;">{escape(idx_label)}</div>'
                f'<div class="txt-body" style="font-size:14px;line-height:1.55;color:{SLATE_800};">{indexes_note}</div>'
                f'</div>'
            )

        commodity_blocks = []
        for cnote in commodity_notes:
            cname = cnote.get("name", "")
            m = mkt_by_name.get(cname, {})
            ticker = m.get("ticker", "") or cnote.get("ticker", "")
            group = m.get("group", "commodity")
            level_str = escape(_fmt_level(m.get("open_price"), group, ticker))
            data_ok = bool(m.get("data_ok"))
            contract = m.get("contract_month")
            contract_tag = f' <span class="txt-muted" style="font-size:11px;color:{SLATE_500};font-weight:400;">({escape(contract)})</span>' if contract else ""

            if data_ok:
                pct = m.get("change_pct")
                color = _change_color(pct)
                move_html = (
                    f'<span style="color:{color};font-weight:700;">{escape(_fmt_pct(pct))}</span>'
                    f' <span class="txt-muted" style="color:{SLATE_500};font-size:12px;">({escape(_fmt_abs(m.get("abs_change"), group, ticker))} · open {level_str})</span>'
                )
                cause_text = (cnote.get("cause_note") or "").strip()
                pot_text = (cnote.get("potential_reason") or "").strip()
                cause_parts = []
                if cause_text:
                    cause_parts.append(f'<div class="txt-body" style="font-size:14px;line-height:1.58;color:{SLATE_800};margin-top:6px;">{escape(cause_text)}</div>')
                if pot_text:
                    cause_parts.append(
                        f'<div class="txt-sub sub-rule" style="font-size:13px;line-height:1.55;color:{SLATE_700};margin-top:5px;padding-left:10px;border-left:2px solid {SLATE_300};">'
                        f'<strong class="txt-main" style="color:{SLATE_900};">Potential reason:</strong> {escape(pot_text)}</div>'
                    )
                cause_html = "".join(cause_parts)
            else:
                move_html = f'<span class="txt-muted" style="color:{SLATE_500};font-size:12px;">open {level_str} · {escape(m.get("digest_note") or "change unavailable")}</span>'
                cause_html = ""

            img_src = _sparkline_img_src(ticker, embed_mode) if ticker else None
            img_html = (
                f'<div style="margin:8px 0 4px 0;">'
                f'<img class="comm-spark" src="{img_src}" alt="{escape(cname)} 30-day sparkline" width="260" '
                f'style="display:block;border:0;width:100%;max-width:260px;height:auto;" /></div>'
                if img_src else ""
            )
            cname_html = (
                f'<a class="txt-main" href="{escape(yahoo_quote_url(ticker))}" style="color:{SLATE_900};text-decoration:none;font-weight:700;">{escape(cname)}</a>'
                if ticker else escape(cname)
            )
            commodity_blocks.append(
                f'<div class="row-bdr" style="padding:12px 0;border-bottom:1px solid {SLATE_200};">'
                f'<div class="txt-main" style="font-size:15px;font-weight:700;color:{SLATE_900};">{cname_html}{contract_tag}</div>'
                f'<div style="font-size:13px;margin-top:2px;">{move_html}</div>'
                f'{img_html}{cause_html}</div>'
            )

        price_changes_section = _section_heading("Price Changes", top_margin=_top_m()) + indexes_block + "".join(commodity_blocks)

    # --- c. Economic Events ---
    econ_section = ""
    econ_items = digest.get("economic_events") or []
    if "economic_events" in sec_set and econ_items:
        econ_html = []
        for ev in econ_items:
            econ_html.append(
                f'<div class="row-bdr" style="padding:11px 0;border-bottom:1px solid {SLATE_200};">'
                f'<div class="link-blue" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:{BLUE};margin-bottom:3px;">'
                f'{escape((ev.get("region_tag") or "US").upper())} <span class="txt-muted" style="color:{SLATE_500};font-weight:500;text-transform:none;letter-spacing:0;">· {escape(ev.get("source_label") or "")}</span></div>'
                f'<div class="txt-main" style="font-size:15px;font-weight:700;color:{SLATE_900};margin-bottom:4px;">{escape(ev.get("event_title") or "")}</div>'
                f'<div class="txt-body" style="font-size:14px;line-height:1.58;color:{SLATE_800};margin-bottom:4px;">{escape(ev.get("summary") or "")}</div>'
                f'<div class="txt-sub" style="font-size:14px;line-height:1.55;color:{SLATE_700};margin-bottom:6px;"><strong class="txt-main" style="color:{SLATE_900};">Takeaway:</strong> {escape(ev.get("market_impact") or "")}</div>'
                f'<div><a class="link-blue" href="{escape(ev.get("link") or "#")}" style="font-size:12px;color:{BLUE};text-decoration:none;font-weight:600;">Read source &rarr;</a></div>'
                f'</div>'
            )
        econ_section = _section_heading("Economic Events", top_margin=_top_m()) + "".join(econ_html)

    # --- d. Top Stories ---
    stories_section = ""
    stories_items = digest.get("stories") or []
    if "stories" in sec_set and stories_items:
        stories_html = []
        for st in stories_items:
            stories_html.append(
                f'<div class="row-bdr" style="padding:14px 0;border-bottom:1px solid {SLATE_200};">'
                f'<div class="link-blue" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:{BLUE};margin-bottom:4px;">'
                f'{escape(st.get("topic") or "Top Story")} <span class="txt-muted" style="color:{SLATE_500};font-weight:500;">· {escape((st.get("region") or "").upper())} · {escape(st.get("source_label") or "")}</span></div>'
                f'<div class="txt-main" style="font-size:16px;font-weight:700;line-height:1.35;color:{SLATE_900};margin-bottom:6px;">{escape(st.get("headline") or "")}</div>'
                f'<div class="txt-body" style="font-size:14px;line-height:1.6;color:{SLATE_800};margin-bottom:7px;">{escape(st.get("summary") or "")}</div>'
                f'<div class="txt-sub blue-rule" style="font-size:14px;line-height:1.6;color:{SLATE_700};padding-left:11px;border-left:2px solid {BLUE};margin-bottom:7px;">'
                f'<strong class="txt-main" style="color:{SLATE_900};">Analysis:</strong> {escape(st.get("analysis") or "")}</div>'
                f'<div><a class="link-blue" href="{escape(st.get("link") or "#")}" style="font-size:13px;color:{BLUE};text-decoration:none;font-weight:600;">Read source &rarr;</a></div>'
                f'</div>'
            )
        stories_section = _section_heading("Top Stories", top_margin=_top_m()) + "".join(stories_html)

    # --- e. Stock of the Day + Other Notable Movers ---
    stock_section = ""
    sotd = digest.get("stock_of_the_day")
    other_movers = digest.get("other_movers") or []
    if "stock_of_the_day" in sec_set and (isinstance(sotd, dict) or other_movers):
        stock_blocks = []
        if isinstance(sotd, dict):
            company = escape(sotd.get("company") or "")
            raw_ticker = (sotd.get("ticker") or "").strip().upper()
            ticker = escape(raw_ticker)
            ticker_href = escape(yahoo_quote_url(raw_ticker)) if raw_ticker else ""
            ticker_str = f' <a class="link-blue" href="{ticker_href}" style="color:{BLUE};font-weight:700;text-decoration:none;">({ticker})</a>' if ticker else ""
            vq = sotd.get("verified_quote")
            quote_html = ""
            if isinstance(vq, dict) and vq.get("change_pct") is not None:
                q_color = _change_color(vq.get("change_pct"))
                quote_html = f' <span style="font-size:13px;font-weight:700;color:{q_color};margin-left:6px;font-variant-numeric:tabular-nums;">${vq["latest_price"]:,.2f} ({vq["change_pct"]:+.2f}%)</span>'
            chart_src = _stock_chart_img_src(raw_ticker, sotd.get("chart_file"), embed_mode)
            chart_html = ""
            if chart_src:
                img_tag = f'<img src="{chart_src}" alt="{ticker or company} stock chart" style="display:block;width:100%;max-width:560px;height:auto;border:0;" />'
                chart_inner = f'<a href="{ticker_href}" style="text-decoration:none;">{img_tag}</a>' if ticker_href else img_tag
                chart_html = f'<div style="margin:10px 0 12px 0;">{chart_inner}</div>'

            stock_blocks.append(
                f'<div style="padding:6px 0 12px 0;">'
                f'<div style="margin-bottom:4px;"><span class="txt-main" style="font-size:14px;font-weight:800;color:{SLATE_900};">{company}</span>{ticker_str}{quote_html}'
                f' <span class="txt-muted" style="font-size:12px;color:{SLATE_500};margin-left:6px;">· {escape(sotd.get("source_label") or "")}</span></div>'
                f'<div class="txt-main" style="font-size:16px;font-weight:700;line-height:1.35;color:{SLATE_900};margin-bottom:4px;">{escape(sotd.get("headline") or "")}</div>'
                f'{chart_html}'
                f'<div class="txt-body" style="font-size:14px;line-height:1.6;color:{SLATE_800};margin-bottom:7px;">{escape(sotd.get("summary") or "")}</div>'
                f'<div class="txt-sub blue-rule" style="font-size:14px;line-height:1.6;color:{SLATE_700};padding-left:11px;border-left:2px solid {NAVY};margin-bottom:7px;">'
                f'<strong class="txt-main" style="color:{SLATE_900};">Analysis:</strong> {escape(sotd.get("analysis") or "")}</div>'
                f'<div><a class="link-blue" href="{escape(sotd.get("link") or "#")}" style="font-size:13px;color:{BLUE};text-decoration:none;font-weight:600;">Read source &rarr;</a></div>'
                f'</div>'
            )
        if other_movers:
            mover_items = []
            for mv in other_movers:
                raw_mtkr = (mv.get("ticker") or "").strip().upper()
                tkr_str = f' (<a class="link-blue" href="{escape(yahoo_quote_url(raw_mtkr))}" style="color:{BLUE};text-decoration:none;font-weight:600;">{escape(raw_mtkr)}</a>)' if raw_mtkr else ""
                mover_items.append(
                    f'<li class="txt-body" style="margin:0 0 6px 0;font-size:13px;line-height:1.5;color:{SLATE_800};">'
                    f'<strong class="txt-main" style="color:{SLATE_900};">{escape(mv.get("company") or "")}</strong>{tkr_str}: {escape(mv.get("note") or "")} '
                    f'<a class="link-blue" href="{escape(mv.get("link") or "#")}" style="color:{BLUE};text-decoration:none;font-weight:600;">Source &rarr;</a></li>'
                )
            stock_blocks.append(
                f'<div class="aside-box" style="background:{SLATE_50};border-left:3px solid {SLATE_300};padding:10px 14px;margin-top:6px;">'
                f'<div class="txt-muted" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:{SLATE_500};margin-bottom:6px;">Other Notable Movers</div>'
                f'<ul style="margin:0;padding-left:18px;">{"".join(mover_items)}</ul></div>'
            )
        stock_section = _section_heading("Stock of the Day", top_margin=_top_m()) + "".join(stock_blocks)

    # --- f. Sports ---
    sports_section = ""
    sports = digest.get("sports") or {}
    if "sports" in sec_set:
        sports_blocks = []
        for sp in (sports.get("team_news") or sports.get("texans_astros") or []):
            sports_blocks.append(
                f'<div class="row-bdr" style="padding:10px 0;border-bottom:1px solid {SLATE_200};">'
                f'<div class="txt-main" style="font-size:15px;font-weight:700;color:{SLATE_900};margin-bottom:4px;">{escape(sp.get("headline", ""))}</div>'
                f'<div class="txt-body" style="font-size:14px;line-height:1.58;color:{SLATE_800};margin-bottom:6px;">{escape(sp.get("summary", ""))}</div>'
                f'<div class="txt-sub sub-rule" style="font-size:14px;line-height:1.55;color:{SLATE_700};padding-left:10px;border-left:2px solid {SLATE_300};margin-bottom:6px;">'
                f'<strong class="txt-main" style="color:{SLATE_900};">Analysis:</strong> {escape(sp.get("analysis", ""))}</div>'
                f'<div><a class="link-blue" href="{escape(sp.get("link") or "#")}" style="font-size:13px;color:{BLUE};text-decoration:none;font-weight:600;">Read source &rarr;</a></div>'
                f'</div>'
            )
        for ts in (sports.get("team_sales") or []):
            sports_blocks.append(
                f'<div class="row-bdr" style="padding:10px 0;border-bottom:1px solid {SLATE_200};">'
                f'<div class="txt-muted" style="font-size:11px;font-weight:700;color:{SLATE_500};text-transform:uppercase;letter-spacing:0.05em;margin-bottom:3px;">Ownership / Team Sale</div>'
                f'<div class="txt-main" style="font-size:15px;font-weight:700;color:{SLATE_900};margin-bottom:4px;">{escape(ts.get("headline", ""))}</div>'
                f'<div class="txt-body" style="font-size:14px;line-height:1.58;color:{SLATE_800};margin-bottom:6px;">{escape(ts.get("summary", ""))}</div>'
                f'<div class="txt-sub sub-rule" style="font-size:14px;line-height:1.55;color:{SLATE_700};padding-left:10px;border-left:2px solid {SLATE_300};margin-bottom:6px;">'
                f'<strong class="txt-main" style="color:{SLATE_900};">Analysis:</strong> {escape(ts.get("analysis", ""))}</div>'
                f'<div><a class="link-blue" href="{escape(ts.get("link") or "#")}" style="font-size:13px;color:{BLUE};text-decoration:none;font-weight:600;">Read source &rarr;</a></div>'
                f'</div>'
            )
        for gr in (sports.get("game_recaps") or []):
            sports_blocks.append(
                f'<div class="row-bdr" style="padding:10px 0;border-bottom:1px solid {SLATE_200};">'
                f'<div class="accent-lbl" style="font-size:11px;font-weight:700;color:{NAVY};text-transform:uppercase;letter-spacing:0.05em;margin-bottom:3px;">{escape(gr.get("team", "Game"))} Recap</div>'
                f'<div class="txt-body" style="font-size:14px;line-height:1.6;color:{SLATE_800};">{escape(gr.get("recap", ""))}</div>'
                f'</div>'
            )
        if sports.get("heat_recap"):
            sports_blocks.append(
                f'<div style="padding:10px 0;">'
                f'<div class="accent-lbl" style="font-size:11px;font-weight:700;color:{NAVY};text-transform:uppercase;letter-spacing:0.05em;margin-bottom:3px;">Miami Heat Recap</div>'
                f'<div class="txt-body" style="font-size:14px;line-height:1.6;color:{SLATE_800};">{escape(sports["heat_recap"])}</div>'
                f'</div>'
            )
        if sports_blocks:
            sports_section = _section_heading("Sports", top_margin=_top_m()) + "".join(sports_blocks)

    # --- g. Misc / Culture & Lifestyle ---
    misc_section = ""
    misc_items = digest.get("misc_items") or []
    if "misc" in sec_set and misc_items:
        misc_html = []
        for mc in misc_items:
            misc_html.append(
                f'<div class="row-bdr" style="padding:11px 0;border-bottom:1px solid {SLATE_200};">'
                f'<div class="link-blue" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:{BLUE};margin-bottom:3px;">'
                f'{escape(mc.get("category") or "Culture")} <span class="txt-muted" style="color:{SLATE_500};font-weight:500;text-transform:none;">· {escape(mc.get("source_label") or "")}</span></div>'
                f'<div class="txt-main" style="font-size:15px;font-weight:700;color:{SLATE_900};margin-bottom:4px;">{escape(mc.get("headline") or "")}</div>'
                f'<div class="txt-body" style="font-size:14px;line-height:1.58;color:{SLATE_800};margin-bottom:5px;">{escape(mc.get("summary") or "")}</div>'
                f'<div class="txt-sub" style="font-size:13px;line-height:1.5;color:{SLATE_700};margin-bottom:6px;"><strong class="txt-main" style="color:{SLATE_900};">Why it matters:</strong> {escape(mc.get("takeaway") or "")}</div>'
                f'<div><a class="link-blue" href="{escape(mc.get("link") or "#")}" style="font-size:12px;color:{BLUE};text-decoration:none;font-weight:600;">Read source &rarr;</a></div>'
                f'</div>'
            )
        misc_section = _section_heading("Culture & Interests", top_margin=_top_m()) + "".join(misc_html)

    manage_footer = ""
    if manage_url:
        manage_footer = (
            f' · <a class="link-blue" href="{escape(manage_url)}" style="color:{BLUE};text-decoration:none;font-weight:600;">Update preferences or unsubscribe</a>'
        )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>{escape(newsletter_title)} — {escape(date_label)}</title>
  <style>
    :root {{ color-scheme: light dark; supported-color-schemes: light dark; }}
    @media only screen and (max-width: 480px) {{
      .outer-wrap {{ padding: 8px 0 !important; }}
      .content-pad {{ padding-left: 16px !important; padding-right: 16px !important; }}
      .comm-spark {{ max-width: 100% !important; width: 100% !important; }}
    }}
    @media (prefers-color-scheme: dark) {{
      body, .page-bg {{ background-color: #0b1120 !important; color: #f1f5f9 !important; }}
      .card-bg {{ background-color: #111827 !important; border-color: #1f2937 !important; }}
      .aside-box {{ background-color: #1e293b !important; border-left-color: #60a5fa !important; }}
      .txt-main {{ color: #f8fafc !important; }}
      .txt-body {{ color: #e2e8f0 !important; }}
      .txt-sub {{ color: #cbd5e1 !important; }}
      .txt-muted {{ color: #94a3b8 !important; }}
      .sec-head {{ color: #60a5fa !important; border-bottom-color: #3b82f6 !important; }}
      .accent-lbl {{ color: #93c5fd !important; }}
      .link-blue {{ color: #60a5fa !important; }}
      .row-bdr {{ border-bottom-color: #1f2937 !important; }}
      .th-bdr {{ border-bottom-color: #334155 !important; }}
      .sub-rule {{ border-left-color: #475569 !important; }}
      .blue-rule {{ border-left-color: #60a5fa !important; }}
    }}
  </style>
</head>
<body class="page-bg" style="margin:0;padding:0;background-color:{BG_PAGE};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:{SLATE_900};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="outer-wrap page-bg" style="background-color:{BG_PAGE};padding:16px 8px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="card-bg" style="max-width:640px;background-color:{WHITE};border:1px solid {SLATE_200};">
          <tr>
            <td class="content-pad row-bdr" style="padding:22px 24px 16px 24px;border-bottom:1px solid {SLATE_200};">
              <div class="accent-lbl" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:{NAVY};">{escape(newsletter_title)}</div>
              <div class="txt-main" style="font-size:22px;font-weight:800;color:{SLATE_900};margin-top:4px;">{escape(date_label)}</div>
              <div class="txt-muted" style="font-size:12px;color:{SLATE_500};margin-top:4px;">Prepared for {escape(user_name)} · ~{int(target_read_minutes)} min read</div>
            </td>
          </tr>
          <tr>
            <td class="content-pad" style="padding:18px 24px 26px 24px;">
              {snapshot_section}
              {price_changes_section}
              {econ_section}
              {stories_section}
              {stock_section}
              {sports_section}
              {misc_section}

              <div class="txt-muted row-bdr" style="margin-top:26px;padding-top:12px;border-top:1px solid {SLATE_200};font-size:11px;color:{SLATE_500};">
                All market figures are verified against live data as of market open.{manage_footer}
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
"""
