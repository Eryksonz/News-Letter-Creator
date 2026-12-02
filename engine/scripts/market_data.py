"""Stage 2a – Close-to-open price change for each asset.

Reads config/feeds.yaml from the project root.
Writes data/market_data.json at the project root with numeric values
(None when unavailable); formatting is applied only for stdout display.

Data sanity checks:
  - Indexes (group: index):
      1. 15:55-bar close vs yfinance 1d close on prior_date within 0.5%.
      2. ref_date 9:30 open lies within ref_date's 1d [low, high].
  - Futures / commodities (group: commodity):
      1. ref_date 9:30 open lies within ref_date's 1d [low, high] (checked
         against the active contract `underlyingSymbol` when available, else ticker).
      2. Cross-validate close-to-open % move against the ETF proxy
         (GLD, SLV, USO, BNO, UNG) from yfinance: signs must match and
         |fut_pct - etf_pct| <= 2.0 pp (3.0 pp for UNG and USO).
  - Prints contract month used by 5-minute bars (including Henry Hub & Brent).
  - When data_ok=False: change fields are null, digest_note is
    "change unavailable (data check failed)".
  - unusual_move=True when data_ok=True and |change_pct| > 3% (index) or > 5% (commodity).

Usage:
    python scripts/market_data.py
    python scripts/market_data.py --date 2026-11-23
    python scripts/market_data.py --date 2026-11-24
"""

import argparse
import json
import re
from datetime import datetime, time, timedelta
from pathlib import Path

import pandas as pd
import pytz
import yaml
import yfinance as yf

# ---------------------------------------------------------------------------
PROJECT_ROOT = Path(__file__).resolve().parents[1]
CONFIG_PATH = PROJECT_ROOT / "config" / "feeds.yaml"
MANIFEST_PATH = PROJECT_ROOT / "data" / "runtime_manifest.json"
OUTPUT_PATH = PROJECT_ROOT / "data" / "market_data.json"
NY_TZ = pytz.timezone("America/New_York")

FUTURES_ETF_PROXY = {
    "CL=F": ("USO", 3.0),
    "BZ=F": ("BNO", 2.0),
    "NG=F": ("UNG", 3.0),
    "GC=F": ("GLD", 2.0),
    "SI=F": ("SLV", 2.0),
    "HG=F": ("CPER", 3.0),
}

MONTH_CODES = {
    "F": "Jan", "G": "Feb", "H": "Mar", "J": "Apr",
    "K": "May", "M": "Jun", "N": "Jul", "Q": "Aug",
    "U": "Sep", "V": "Oct", "X": "Nov", "Z": "Dec",
}

if MANIFEST_PATH.is_file():
    cfg = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    assets = cfg.get("market_assets", [])
else:
    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        cfg = yaml.safe_load(f)
    assets = cfg.get("market_data", {}).get("assets", [])

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _find_prior_session(df, ref_date):
    """Most recent trading date < ref_date that has regular-session bars (09:30..15:55 ET)."""
    reg_mask = (df.index.time >= time(9, 30)) & (df.index.time < time(16, 0))
    reg_df = df.loc[reg_mask]
    prior_dates = sorted({d for d in reg_df.index.date if d < ref_date})
    return prior_dates[-1] if prior_dates else None


def _last_bar_before(df, target_date, cutoff_time):
    """Last bar on `target_date` strictly before `cutoff_time` (15:55 bar Close = 4:00 PM ET)."""
    cutoff_dt = NY_TZ.localize(datetime.combine(target_date, cutoff_time))
    day_df = df.loc[(df.index.date == target_date) & (df.index < cutoff_dt)]
    if day_df.empty:
        return None, None
    row = day_df.iloc[-1]
    return row.name, row


def _closest_bar_at(df, target_date, target_time, tolerance_min=5):
    """Bar closest to `target_date + target_time` within +-tolerance_min minutes."""
    target_dt = NY_TZ.localize(datetime.combine(target_date, target_time))
    low = target_dt - timedelta(minutes=tolerance_min)
    high = target_dt + timedelta(minutes=tolerance_min)
    subset = df.loc[(df.index >= low) & (df.index <= high)]
    if subset.empty:
        return None, None
    deltas = (subset.index - target_dt).to_series().abs()
    row = subset.iloc[deltas.values.argmin()]
    return row.name, row


def _download_5m(ticker, ref_date):
    end_dt = datetime.combine(ref_date + timedelta(days=1), time(0, 0))
    start_dt = end_dt - timedelta(days=10)
    df = yf.download(
        ticker,
        start=start_dt.strftime("%Y-%m-%d"),
        end=end_dt.strftime("%Y-%m-%d"),
        interval="5m",
        progress=False,
    )
    if df.empty:
        return df
    if isinstance(df.columns, pd.MultiIndex):
        df.columns = df.columns.get_level_values(0)
    df = df.dropna(subset=["Open", "Close"])
    if df.empty:
        return df
    if df.index.tz is None:
        df.index = df.index.tz_localize("UTC").tz_convert(NY_TZ)
    else:
        df.index = df.index.tz_convert(NY_TZ)
    return df


def _fetch_daily_ohlc(ticker, target_date):
    """Return {'low': float, 'high': float, 'close': float} for `target_date`, or None."""
    try:
        start_str = (target_date - timedelta(days=4)).strftime("%Y-%m-%d")
        end_str = (target_date + timedelta(days=1)).strftime("%Y-%m-%d")
        d1 = yf.download(ticker, start=start_str, end=end_str, interval="1d", progress=False)
        if d1.empty:
            return None
        if isinstance(d1.columns, pd.MultiIndex):
            d1.columns = d1.columns.get_level_values(0)
        d1 = d1.dropna(subset=["Low", "High", "Close"])
        for idx, row in d1.iterrows():
            if idx.date() == target_date:
                return {
                    "low": float(row["Low"]),
                    "high": float(row["High"]),
                    "close": float(row["Close"]),
                }
    except Exception:
        return None
    return None


def _decode_contract_month(underlying_sym):
    if not underlying_sym:
        return None
    m = re.search(r"([FGHJKMNQUVXZ])(\d{2})(?:\.|$)", underlying_sym)
    if not m:
        return None
    mon = MONTH_CODES.get(m.group(1), m.group(1))
    yr = 2000 + int(m.group(2))
    return f"{mon} {yr}"


def _fetch_contract_info(ticker):
    try:
        info = yf.Ticker(ticker).info or {}
        u = info.get("underlyingSymbol")
        return {
            "underlying_symbol": u,
            "contract_month": _decode_contract_month(u),
            "short_name": info.get("shortName"),
            "expire_date": info.get("expireIsoDate"),
        }
    except Exception:
        return {}


def _fetch_etf_proxy_move(etf_ticker, prior_date, ref_date):
    """Fetch prior 15:55 close -> ref_date 9:30 open % change for an ETF proxy."""
    try:
        df = _download_5m(etf_ticker, ref_date)
        if df.empty:
            return None
        cts, crow = _last_bar_before(df, prior_date, time(16, 0))
        ots, orow = _closest_bar_at(df, ref_date, time(9, 30), tolerance_min=5)
        if cts is None or ots is None:
            return None
        c = float(crow["Close"])
        o = float(orow["Open"])
        pct = (o - c) / c * 100
        return {
            "ticker": etf_ticker,
            "close_ts": cts.isoformat(),
            "close_price": round(c, 4),
            "open_ts": ots.isoformat(),
            "open_price": round(o, 4),
            "change_pct": round(pct, 4),
        }
    except Exception:
        return None


def _fmt_num(val, signed=False):
    if val is None:
        return "N/A"
    return f"{val:+.4f}" if signed else f"{val:.4f}"


def _fmt_pct(val):
    if val is None:
        return "N/A"
    return f"{val:+.2f}%"


# ---------------------------------------------------------------------------
# Core
# ---------------------------------------------------------------------------

def fetch_price_change(ticker, group, ref_date):
    """Compute prior regular-session close (4:00 PM ET) to ref_date open (9:30 AM ET)."""
    na = {
        "close_ts": None,
        "close_price": None,
        "open_ts": None,
        "open_price": None,
        "abs_change": None,
        "change_pct": None,
        "daily_range": None,
        "in_daily_range": None,
        "etf_proxy": None,
        "contract_month": None,
        "underlying_symbol": None,
        "data_ok": False,
        "unusual_move": False,
        "digest_note": "",
        "warning": "",
        "error": "",
    }
    try:
        df = _download_5m(ticker, ref_date)
        if df.empty:
            na["error"] = "empty DataFrame"
            return na

        prior_date = _find_prior_session(df, ref_date)
        if prior_date is None:
            na["error"] = "no prior regular session in data"
            return na

        close_ts, close_row = _last_bar_before(df, prior_date, time(16, 0))
        if close_ts is None:
            na["error"] = f"no close bar before 16:00 on {prior_date}"
            return na

        close_price = float(close_row["Close"])

        open_ts, open_row = _closest_bar_at(df, ref_date, time(9, 30), tolerance_min=5)
        if open_ts is None:
            na["close_ts"] = close_ts.isoformat()
            na["close_price"] = round(close_price, 4)
            na["error"] = f"no open bar on {ref_date} within 5 min of 09:30"
            return na

        open_price = float(open_row["Open"])
        raw_abs_change = open_price - close_price
        raw_change_pct = (raw_abs_change / close_price) * 100

        warnings = []
        contract_info = _fetch_contract_info(ticker) if ticker.endswith("=F") else {}
        underlying_sym = contract_info.get("underlying_symbol")
        contract_month = contract_info.get("contract_month")

        # Range check: 9:30 open lies within ref_date's 1d [low, high]
        range_ticker = underlying_sym or ticker
        ref_daily = _fetch_daily_ohlc(range_ticker, ref_date)
        if ref_daily is None and range_ticker != ticker:
            ref_daily = _fetch_daily_ohlc(ticker, ref_date)
            range_ticker = ticker

        daily_range = None
        in_daily_range = None
        if ref_daily is not None:
            lo, hi = ref_daily["low"], ref_daily["high"]
            daily_range = [round(lo, 4), round(hi, 4)]
            in_daily_range = (lo <= open_price <= hi)
            if not in_daily_range:
                warnings.append(
                    f"9:30 open ({open_price:.4f}) outside {range_ticker} 1d [low, high] "
                    f"[{lo:.4f}, {hi:.4f}] on {ref_date}"
                )

        etf_proxy_res = None
        if group == "index":
            # Keep 0.5% 15:55 close vs 1d close check for indexes
            prior_daily = _fetch_daily_ohlc(ticker, prior_date)
            if prior_daily and prior_daily["close"] > 0:
                diff_pct = (close_price - prior_daily["close"]) / prior_daily["close"] * 100
                if abs(diff_pct) > 0.5:
                    warnings.append(
                        f"15:55 close ({close_price:.4f}) disagrees with 1d close "
                        f"({prior_daily['close']:.4f}) on {prior_date} by {diff_pct:+.2f}% (>0.5%)"
                    )
        else:
            # Cross-validate futures move against ETF proxy prior-close-to-9:30-open
            proxy_cfg = FUTURES_ETF_PROXY.get(ticker)
            if proxy_cfg:
                etf_ticker, tol_pp = proxy_cfg
                etf_proxy_res = _fetch_etf_proxy_move(etf_ticker, prior_date, ref_date)
                if etf_proxy_res is None:
                    warnings.append(f"ETF proxy {etf_ticker} intraday data unavailable")
                else:
                    etf_pct = etf_proxy_res["change_pct"]
                    signs_match = (raw_change_pct >= 0 and etf_pct >= 0) or (raw_change_pct < 0 and etf_pct < 0)
                    diff_pp = abs(raw_change_pct - etf_pct)
                    etf_proxy_res["diff_pp"] = round(diff_pp, 4)
                    etf_proxy_res["tol_pp"] = tol_pp
                    etf_proxy_res["signs_match"] = signs_match
                    if not signs_match:
                        warnings.append(
                            f"sign mismatch vs {etf_ticker}: fut={raw_change_pct:+.2f}% vs {etf_ticker}={etf_pct:+.2f}%"
                        )
                    elif diff_pp > tol_pp:
                        warnings.append(
                            f"size mismatch vs {etf_ticker}: |{raw_change_pct:+.2f}% - {etf_pct:+.2f}%| = {diff_pp:.2f} pp (>{tol_pp:.1f} pp)"
                        )

        warning_str = "; ".join(warnings)
        data_ok = len(warnings) == 0

        if not data_ok:
            return {
                "close_ts": close_ts.isoformat(),
                "close_price": round(close_price, 4),
                "open_ts": open_ts.isoformat(),
                "open_price": round(open_price, 4),
                "abs_change": None,
                "change_pct": None,
                "daily_range": daily_range,
                "in_daily_range": in_daily_range,
                "etf_proxy": etf_proxy_res,
                "contract_month": contract_month,
                "underlying_symbol": underlying_sym,
                "data_ok": False,
                "unusual_move": False,
                "digest_note": "change unavailable (data check failed)",
                "warning": warning_str,
                "error": "",
            }

        move_threshold = 3.0 if group == "index" else 5.0
        unusual_move = abs(raw_change_pct) > move_threshold

        return {
            "close_ts": close_ts.isoformat(),
            "close_price": round(close_price, 4),
            "open_ts": open_ts.isoformat(),
            "open_price": round(open_price, 4),
            "abs_change": round(raw_abs_change, 4),
            "change_pct": round(raw_change_pct, 4),
            "daily_range": daily_range,
            "in_daily_range": in_daily_range,
            "etf_proxy": etf_proxy_res,
            "contract_month": contract_month,
            "underlying_symbol": underlying_sym,
            "data_ok": True,
            "unusual_move": unusual_move,
            "digest_note": "",
            "warning": "",
            "error": "",
        }

    except Exception as e:
        na["error"] = str(e)
        return na


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(description="Close-to-open market data")
    parser.add_argument(
        "--date",
        type=str,
        default=None,
        help="Reference trading date YYYY-MM-DD (default: today in America/New_York)",
    )
    args = parser.parse_args()

    ref_date = datetime.strptime(args.date, "%Y-%m-%d").date() if args.date else datetime.now(NY_TZ).date()
    print(f"Reference date: {ref_date} (prior session close -> {ref_date} open)\n")

    results = []
    for asset in assets:
        ticker = asset["ticker"]
        name = asset["name"]
        group = asset.get("group", "")
        res = fetch_price_change(ticker, group, ref_date)

        print(f"Asset: {name} ({ticker}) [{group}]")
        if res["contract_month"] or res["underlying_symbol"]:
            print(f"  5m contract : {res['contract_month']} ({res['underlying_symbol']})")
        if res["error"]:
            print(f"  ERROR       : {res['error']}")
        if res["warning"]:
            print(f"  WARNING     : {res['warning']}")
        print(f"  Prior close : {res['close_ts'] or 'N/A'}  {_fmt_num(res['close_price'])}")
        print(f"  Open bar    : {res['open_ts'] or 'N/A'}  {_fmt_num(res['open_price'])}  (in 1d [low,high] {res['daily_range']}: {res['in_daily_range']})")
        if res["etf_proxy"]:
            ep = res["etf_proxy"]
            print(
                f"  ETF proxy   : {ep['ticker']} {ep['close_price']:.4f} -> {ep['open_price']:.4f} "
                f"({_fmt_pct(ep['change_pct'])}, diff={ep['diff_pp']:.2f} pp, tol={ep['tol_pp']:.1f} pp)"
            )
        if not res["data_ok"] and res["digest_note"]:
            print(f"  Change      : {res['digest_note']} (data_ok=False)")
        else:
            flag = "  [UNUSUAL_MOVE]" if res["unusual_move"] else ""
            print(f"  Change      : {_fmt_num(res['abs_change'], signed=True)} ({_fmt_pct(res['change_pct'])}){flag}  (data_ok={res['data_ok']})")
        print()

        results.append({"name": name, "ticker": ticker, "group": group, **res})

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2)
    print(f"Wrote {OUTPUT_PATH}")
    print(f"Feed count in feeds.yaml: {len(cfg.get('feeds', []))}")


if __name__ == "__main__":
    main()
