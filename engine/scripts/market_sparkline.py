"""Stage 2b – 30-day sparkline PNGs for market assets + featured Stock of the Day chart.

Reads config/feeds.yaml from project root.
Writes PNG sparklines & stock charts to data/sparklines/ at the project root.
"""

import argparse
from datetime import datetime, timedelta
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.dates as mdates
import matplotlib.pyplot as plt
import matplotlib.ticker as mticker
import pandas as pd
import pytz
import yaml
import yfinance as yf

import json

PROJECT_ROOT = Path(__file__).resolve().parents[1]
CONFIG_PATH = PROJECT_ROOT / "config" / "feeds.yaml"
MANIFEST_PATH = PROJECT_ROOT / "data" / "runtime_manifest.json"
SPARK_DIR = PROJECT_ROOT / "data" / "sparklines"

if MANIFEST_PATH.is_file():
    cfg = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    assets = cfg.get("market_assets", [])
else:
    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        cfg = yaml.safe_load(f)
    assets = cfg.get("market_data", {}).get("assets", [])
NY_TZ = pytz.timezone("America/New_York")

PALETTE_BLUE = "#3b82f6"
PALETTE_FILL = "#3b82f6"
PALETTE_GRID = "#cbd5e1"
PALETTE_AXIS = "#718096"  # Balanced mid-slate: high contrast on both white (light mode) and dark (#121212) email backgrounds
PALETTE_MUTED = "#64748b"
PALETTE_DARK = "#0f172a"


def get_recent_close(ticker, ref_date, days=30):
    end = (ref_date + timedelta(days=1)).strftime("%Y-%m-%d")
    start = (ref_date - timedelta(days=days)).strftime("%Y-%m-%d")
    try:
        df = yf.download(ticker, start=start, end=end, interval="1d", progress=False)
        if df.empty:
            return None
        if isinstance(df.columns, pd.MultiIndex):
            df.columns = df.columns.get_level_values(0)
        return df["Close"].dropna()
    except Exception:
        return None


def save_sparkline(ticker, series):
    SPARK_DIR.mkdir(parents=True, exist_ok=True)
    fig, ax = plt.subplots(figsize=(4.4, 1.05), dpi=160)
    fig.patch.set_alpha(0.0)
    ax.patch.set_alpha(0.0)
    x = list(range(len(series)))
    vals = series.values.astype(float)
    ymin, ymax = float(vals.min()), float(vals.max())
    pad = max((ymax - ymin) * 0.12, ymin * 0.005, 0.01)
    ax.plot(x, vals, linewidth=1.6, color=PALETTE_BLUE, solid_capstyle="round", zorder=3)
    ax.fill_between(x, vals, ymin - pad * 0.5, color=PALETTE_FILL, alpha=0.14, zorder=2)
    ax.scatter([x[-1]], [vals[-1]], color=PALETTE_BLUE, s=22, zorder=4)
    ax.set_xlim(-0.2, max(len(x) - 0.5, 1))
    ax.set_ylim(ymin - pad * 0.5, ymax + pad * 0.5)
    ax.axis("off")
    fig.subplots_adjust(left=0.01, right=0.99, top=0.95, bottom=0.05)
    fname = ticker.replace("=", "").replace("^", "") + ".png"
    out = SPARK_DIR / fname
    fig.savefig(out, dpi=160, transparent=True)
    plt.close(fig)
    return out


def generate_stock_chart(ticker: str, ref_date=None, trading_days: int = 5) -> Path | None:
    """Render a clean blue/white/gray 5-trading-day price chart for the Stock of the Day."""
    if not ticker or not ticker.isascii():
        return None
    sym = ticker.strip().upper()
    if not sym or len(sym) > 8:
        return None
    ref = ref_date or datetime.now(NY_TZ).date()

    # Prefer 30m intraday bars across the last 5 trading days (smooth Google/Yahoo-style 5D chart)
    end_str = (ref + timedelta(days=1)).strftime("%Y-%m-%d")
    start_str = (ref - timedelta(days=14)).strftime("%Y-%m-%d")
    vals = None
    day_starts: list[tuple[int, str]] = []
    mode_label = f"{trading_days}-day"

    try:
        df = yf.download(sym, start=start_str, end=end_str, interval="30m", progress=False)
        if not df.empty:
            if isinstance(df.columns, pd.MultiIndex):
                df.columns = df.columns.get_level_values(0)
            df = df.dropna(subset=["Close"])
            if not df.empty:
                if df.index.tz is None:
                    df.index = df.index.tz_localize("UTC").tz_convert(NY_TZ)
                else:
                    df.index = df.index.tz_convert(NY_TZ)
                uniq_dates = sorted({d for d in df.index.date if d <= ref})
                keep_dates = set(uniq_dates[-trading_days:])
                sub = df.loc[[d in keep_dates for d in df.index.date]]
                if len(sub) >= 4:
                    vals = sub["Close"].values.astype(float)
                    seen_d = set()
                    for idx_i, ts in enumerate(sub.index):
                        d = ts.date()
                        if d not in seen_d:
                            seen_d.add(d)
                            day_starts.append((idx_i, d.strftime("%b %d")))
    except Exception:
        vals = None

    # Fallback to last `trading_days` daily closes if intraday unavailable
    if vals is None:
        series = get_recent_close(sym, ref, days=15)
        if series is None or len(series) < 2:
            return None
        series = series.iloc[-trading_days:]
        vals = series.values.astype(float)
        day_starts = [(i, ts.strftime("%b %d")) for i, ts in enumerate(series.index)]

    SPARK_DIR.mkdir(parents=True, exist_ok=True)
    fig, ax = plt.subplots(figsize=(5.6, 1.9), dpi=180)
    fig.patch.set_alpha(0.0)
    ax.patch.set_alpha(0.0)

    x = list(range(len(vals)))
    ymin, ymax = float(vals.min()), float(vals.max())
    pad = max((ymax - ymin) * 0.14, ymin * 0.008, 0.25)

    ax.plot(x, vals, linewidth=1.35, color=PALETTE_BLUE, solid_capstyle="round", zorder=3)
    ax.fill_between(x, vals, ymin - pad * 0.6, color=PALETTE_BLUE, alpha=0.13, zorder=2)
    ax.scatter([x[-1]], [vals[-1]], color=PALETTE_BLUE, s=24, zorder=4)

    ax.set_xlim(-0.3, max(len(x) - 0.5, 1))
    ax.set_ylim(ymin - pad * 0.6, ymax + pad * 0.6)
    ax.grid(False)

    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color(PALETTE_AXIS)
    ax.spines["left"].set_linewidth(1.1)
    ax.spines["bottom"].set_color(PALETTE_AXIS)
    ax.spines["bottom"].set_linewidth(1.1)

    ax.yaxis.set_major_locator(mticker.MaxNLocator(4))
    ax.yaxis.set_major_formatter(mticker.StrMethodFormatter("${x:,.0f}" if ymax >= 50 else "${x:,.2f}"))
    ax.tick_params(axis="y", colors=PALETTE_AXIS, labelsize=8.5, width=1.0, length=3)

    ax.set_xticks([pos for pos, _ in day_starts])
    ax.set_xticklabels([lbl for _, lbl in day_starts])
    ax.tick_params(axis="x", colors=PALETTE_AXIS, labelsize=8.5, width=1.0, length=3, pad=4)

    fig.tight_layout(pad=0.4)
    safe = sym.replace("=", "").replace("^", "").replace("/", "")
    out = SPARK_DIR / f"stock_{safe}.png"
    fig.savefig(out, dpi=180, transparent=True)
    plt.close(fig)
    return out


def main():
    parser = argparse.ArgumentParser(description="30-day asset sparklines")
    parser.add_argument("--date", type=str, default=None, help="End date YYYY-MM-DD (default: today ET)")
    parser.add_argument("--stock", type=str, default=None, help="Optional single stock ticker to render a featured chart")
    args = parser.parse_args()

    ref_date = datetime.strptime(args.date, "%Y-%m-%d").date() if args.date else datetime.now(NY_TZ).date()

    if args.stock:
        path = generate_stock_chart(args.stock, ref_date=ref_date)
        if path:
            print(f"Stock chart saved: {args.stock.upper()} -> {path}")
        else:
            print(f"No data: {args.stock.upper()}; stock chart not created.")
        return

    for asset in assets:
        ticker = asset["ticker"]
        name = asset["name"]
        series = get_recent_close(ticker, ref_date)
        if series is not None and len(series) > 1:
            path = save_sparkline(ticker, series)
            print(f"Sparkline saved: {name} ({ticker})  {len(series)} pts -> {path}")
        else:
            print(f"No data: {name} ({ticker}); sparkline not created.")


if __name__ == "__main__":
    main()
